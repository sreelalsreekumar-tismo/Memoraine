// The computer app with its data in a shared folder: a folder that is late, gone, in use elsewhere, or changed by another device.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { launch } from './harness.mjs';
const { migrate } = createRequire(import.meta.url)('../electron/schema.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-e2e-folder-'));
const make = (dir, ...pages) => { fs.mkdirSync(dir, { recursive: true }); const db = new DatabaseSync(path.join(dir, 'memoraine.db')); migrate(db); for (const [t, c] of pages) db.prepare('INSERT INTO pages(title,content) VALUES(?,?)').run(t, c ?? ''); db.close(); };
const edit = (dir, fn) => { const db = new DatabaseSync(path.join(dir, 'memoraine.db')); try { return fn(db); } finally { db.close(); } };
const chosen = shared => dir => fs.writeFileSync(path.join(dir, 'location.json'), JSON.stringify({ dir: shared }));
const answers = o => ({ MEMORAINE_ANSWERS: JSON.stringify(o) });
const titles = async a => (await a.sql('SELECT title FROM pages ORDER BY id')).map(p => p.title);
async function withApp(opts, fn) { const a = await launch(opts); try { await fn(a); } finally { await a.close(); } }

test('A folder that appears some seconds after the start is waited for: the window is there at once, the notes follow', async () => {
  const dir = path.join(tmp(), 'cloud'); // not there yet
  await withApp({ prepare: chosen(dir), env: { MEMORAINE_FOLDER_WAIT: '60000', ...answers({}) } }, async a => {
    make(dir + '-x', ['From the cloud']); fs.renameSync(dir + '-x', dir);
    await a.until(`document.body.innerText.includes('From the cloud')`, 'the notes', 10000);
    assert.ok(!fs.existsSync(path.join(a.dir, 'memoraine.db')), 'no other database was made');
  });
});

test('A folder that stays away: this computer\'s copy stands in, Settings says so, and "Use the default" ends it', async () => {
  const dir = path.join(tmp(), 'gone');
  await withApp({ prepare: d => { make(d, ['Old copy']); chosen(dir)(d); }, env: { MEMORAINE_FOLDER_WAIT: '0', ...answers({ folder: 1, stay: 0 }) } }, async a => {
    assert.deepEqual(await titles(a), ['Old copy']); await a.run("INSERT INTO pages(title) VALUES('Meanwhile')");
    assert.equal(JSON.parse(fs.readFileSync(path.join(a.dir, 'location.json'), 'utf8')).away.edited, true);
    await a.key(',', { ctrl: true }); await a.until(`document.querySelector('.setnav .badge')`, 'a dot on Backup, because the folder is away'); await a.click('.setnav button', 'Backup'); await a.until(`document.getElementById('data-fallback')`, 'the note in Settings');
    await a.ev(`document.getElementById('data-default').click()`); await a.until(`!document.getElementById('data-default')`, 'back on the default');
    assert.ok(!fs.existsSync(path.join(a.dir, 'location.json'))); assert.deepEqual(await titles(a), ['Old copy', 'Meanwhile']);
  });
});

test('A page that is open follows changes from another device; with unsaved typing both changes are kept', async () => {
  const dir = tmp(); make(dir, ['Plan', '<p>first</p><p>middle</p><p>last</p>']);
  await withApp({ prepare: chosen(dir), env: answers({}) }, async a => {
    await a.until(`document.body.innerText.includes('Plan')`, 'the page list'); await a.ev(`[...document.querySelectorAll('.list-row')].find(e => e.textContent.includes('Plan')).click()`);
    await a.until(`document.querySelector('.ProseMirror')?.innerText.includes('middle')`, 'the page');
    edit(dir, db => db.prepare("UPDATE pages SET content=? WHERE id=1").run('<p>first</p><p>middle, from the phone</p><p>last</p>'));
    await a.until(`document.querySelector('.ProseMirror').innerText.includes('from the phone')`, 'the change in the open page', 9000);
    // the other device changes the first paragraph just before unsaved typing at the end is saved
    const type = t => a.ev(`(() => { const p = document.querySelector('.ProseMirror'); p.focus(); const last = [...p.querySelectorAll('p')].find(e => e.textContent.startsWith('last')); const s = getSelection(); s.selectAllChildren(last); s.collapseToEnd(); document.execCommand('insertText', false, ${JSON.stringify(t)}); })()`);
    await type(' typed here'); edit(dir, db => db.prepare("UPDATE pages SET content=? WHERE id=1").run('<p>first, changed</p><p>middle, from the phone</p><p>last</p>'));
    await a.sleep(1500);
    const [p] = await a.sql('SELECT content FROM pages WHERE id=1'); assert.match(p.content, /first, changed/); assert.match(p.content, /last typed here/); assert.equal((await titles(a)).length, 1);
    // both change the same paragraph: the typing stays, the other version becomes its own page
    await type(' again'); edit(dir, db => db.prepare("UPDATE pages SET content=? WHERE id=1").run(p.content.replace('last typed here', 'last from the phone')));
    await a.sleep(1500);
    assert.match((await a.sql('SELECT content FROM pages WHERE id=1'))[0].content, /last typed here again/);
    assert.deepEqual(await titles(a), ['Plan', 'Plan (other version)']); assert.match((await a.sql('SELECT content FROM pages WHERE id=2'))[0].content, /last from the phone/);
  });
});

test('Another device that opens the data is noticed: its lock is left alone, and "use it here anyway" takes it over', async () => {
  const dir = tmp(), lock = path.join(dir, 'memoraine.lock'), owner = () => { try { return JSON.parse(fs.readFileSync(lock, 'utf8')).device; } catch { return null; } };
  const theirs = () => fs.writeFileSync(lock, JSON.stringify({ device: 'home-laptop', at: Date.now() }));
  make(dir, ['Shared']);
  const wait = async (fn, what) => { for (let i = 0; i < 90; i++) { if (fn()) return; await new Promise(r => setTimeout(r, 100)); } throw new Error('timed out: ' + what); };
  await withApp({ prepare: chosen(dir), env: answers({ lock: 0 }) }, async a => { // "Close it here"
    await wait(() => owner() === os.hostname(), 'this computer holds the lock while its window is open');
    theirs(); await a.sleep(6500); assert.equal(owner(), 'home-laptop');
  });
  assert.equal(owner(), 'home-laptop'); fs.rmSync(lock);
  await withApp({ prepare: chosen(dir), env: answers({ lock: 1 }) }, async () => { await wait(() => owner() === os.hostname(), 'the lock'); theirs(); await wait(() => owner() === os.hostname(), 'taken over'); });
});

test('Replacing the data of a folder that another device has open is stopped before anything is changed', async () => {
  const dir = tmp(); make(dir, ['Theirs']); fs.writeFileSync(path.join(dir, 'memoraine.lock'), JSON.stringify({ device: 'phone-1', at: Date.now() }));
  await withApp({ prepare: d => make(d, ['Mine']), env: { MEMORAINE_PICK_DIR: dir, MEMORAINE_DATA_ANSWER: 'copy', ...answers({ 'lock-choose': 0 }) } }, async a => {
    assert.equal(await a.ev('window.native.dataFolder.choose()'), null);
    assert.deepEqual(edit(dir, db => db.prepare('SELECT title FROM pages').all().map(r => r.title)), ['Theirs']); assert.deepEqual(await titles(a), ['Mine']); assert.ok(!fs.existsSync(path.join(a.dir, 'location.json')));
  });
});
