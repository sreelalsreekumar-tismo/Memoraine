// The data folder: replacing data safely, noticing what other devices change, and working without the folder for a while.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const df = require('../electron/datafolder.cjs'), storeLib = require('../electron/store.cjs');
const { importChanges } = require('../electron/away.cjs'), ics = require('../electron/ics.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem store #1 ')); // a space and a # in the path, as real folders have
const DB = 'memoraine.db';
const make = (dir, ...titles) => { const db = new DatabaseSync(path.join(dir, DB)); migrate(db); for (const t of titles) db.prepare('INSERT INTO pages(title) VALUES(?)').run(t); db.close(); };
const titlesIn = file => { const db = new DatabaseSync(file); try { assert.equal(db.prepare('PRAGMA quick_check').get().quick_check, 'ok'); return db.prepare('SELECT title FROM pages ORDER BY id').all().map(r => r.title); } finally { db.close(); } };
const titles = s => s.use(db => db.prepare('SELECT title FROM pages ORDER BY id').all().map(r => r.title));
const add = (s, t) => s.use(db => db.prepare('INSERT INTO pages(title) VALUES(?)').run(t));
/** A store on this computer's own folder, optionally moved to a shared one. */
function start({ own = ['mine'], shared } = {}) {
  const ud = tmp(); if (own) make(ud, ...own);
  if (shared) df.saveChoice(ud, shared);
  const s = storeLib.create({ userData: ud, device: 'laptop' }); s.open(df.resolve(ud)); return { ud, s };
}
const old = (dir, re) => fs.readdirSync(path.join(dir, 'backups')).filter(f => re.test(f));

test('replacing data that another program has open stops with an error and leaves it untouched; once closed it works and nothing is damaged', () => {
  const dir = tmp(); make(dir, 'theirs');
  const helper = new DatabaseSync(path.join(dir, DB)); helper.exec('PRAGMA journal_mode=WAL'); helper.prepare("INSERT INTO pages(title) VALUES('written by the helper')").run(); // still in the -wal file
  const { ud, s } = start();
  assert.throws(() => s.switchTo(dir, 'copy'), /Another program has the data/);
  assert.equal(s.where.shared, false); assert.deepEqual(titles(s), ['mine'], 'the app goes on with what it had');
  assert.deepEqual(helper.prepare('SELECT title FROM pages').all().map(r => r.title), ['theirs', 'written by the helper']);
  assert.ok(!fs.existsSync(path.join(dir, DB + '.new')) && !fs.existsSync(path.join(ud, 'location.json')));
  helper.close();
  s.switchTo(dir, 'copy'); assert.deepEqual(titles(s), ['mine']); s.close();
  assert.deepEqual(titlesIn(path.join(dir, DB)), ['mine']);
  assert.ok(old(ud, /^before-replace.*\.db$/).some(f => titlesIn(path.join(ud, 'backups', f)).includes('written by the helper')), 'the backup also has what was only in the -wal file');
});
test('a journal left in the folder by an interrupted write is not applied to the new data', () => {
  const dir = tmp(); make(dir, ...Array.from({ length: 200 }, (_, i) => 'old ' + i));
  const w = new DatabaseSync(path.join(dir, DB)); w.exec('PRAGMA cache_size=1; BEGIN'); w.prepare("UPDATE pages SET content=?").run('x'.repeat(3000));
  const journal = fs.readFileSync(path.join(dir, DB + '-journal')); assert.ok(journal.length > 0); w.exec('ROLLBACK'); w.close();
  fs.writeFileSync(path.join(dir, DB + '-journal'), journal);
  const { s } = start({ own: Array.from({ length: 200 }, (_, i) => 'new ' + i) });
  s.switchTo(dir, 'copy'); assert.equal(titles(s)[199], 'new 199'); s.close();
  assert.equal(titlesIn(path.join(dir, DB)).length, 200); assert.ok(!fs.existsSync(path.join(dir, DB + '-journal')));
});
test('the copy of replaced data survives the clearing of daily backups', () => {
  const dir = tmp(); make(dir, 'precious'); const { ud, s } = start(), b = path.join(ud, 'backups');
  for (let i = 1; i <= 20; i++) fs.writeFileSync(path.join(b, `memoraine-2026-01-${String(i).padStart(2, '0')}.db`), '');
  s.switchTo(dir, 'copy'); s.close();
  const again = storeLib.create({ userData: ud, device: 'laptop' }); again.open(df.resolve(ud)); again.close();
  assert.equal(old(ud, /^memoraine-/).length, 14); assert.deepEqual(titlesIn(path.join(b, old(ud, /^before-replace/)[0])), ['precious']);
});
test('a changed or replaced shared file is read again at once, the file is never held open, and this app\'s own writes are not reported as changes', () => {
  const dir = tmp(); make(dir, 'one'); const { s } = start({ shared: dir }), file = path.join(dir, DB);
  assert.deepEqual(titles(s), ['one']); add(s, 'two'); assert.equal(s.poll().changed, false);
  const other = tmp(); fs.copyFileSync(file, path.join(other, DB)); const o = new DatabaseSync(path.join(other, DB)); o.prepare("INSERT INTO pages(title) VALUES('from the phone')").run(); o.close();
  add(s, 'three'); // the same number of commits on both sides since the copy
  fs.renameSync(path.join(other, DB), file); // the way a sync tool replaces a file: fails on Windows if anyone has it open
  assert.deepEqual(titles(s), ['one', 'two', 'from the phone']); assert.equal(s.poll().changed, true, 'reported, also right after a local write'); assert.equal(s.poll().changed, false);
  add(s, 'four'); s.close(); assert.deepEqual(titlesIn(file), ['one', 'two', 'from the phone', 'four']);
});
test('while the shared file is missing or cut off nothing is written or created, and work goes on when it is back', () => {
  const dir = tmp(); make(dir, ...Array.from({ length: 300 }, (_, i) => 'p' + i)); const { s } = start({ shared: dir }), file = path.join(dir, DB), good = fs.readFileSync(file);
  fs.rmSync(file); assert.throws(() => titles(s), /no Memoraine data file/); assert.ok(!fs.existsSync(file)); assert.match(s.poll().problem, /no Memoraine/);
  fs.writeFileSync(file, good.subarray(0, Math.floor(good.length / 2))); assert.throws(() => add(s, 'x'), /damaged/); assert.equal(fs.statSync(file).size, Math.floor(good.length / 2));
  fs.writeFileSync(file, good); assert.deepEqual(s.poll(), { changed: true, problem: '' }); assert.equal(titles(s).length, 300); s.close();
});
test('switching to a folder with a damaged or empty file fails and changes nothing, also for the next start', () => {
  for (const content of ['not a database at all, but long enough to look at'.repeat(40), '']) {
    const dir = tmp(); fs.writeFileSync(path.join(dir, DB), content); const { ud, s } = start();
    assert.throws(() => s.switchTo(dir, 'use'), /damaged|empty/); assert.deepEqual(titles(s), ['mine']); assert.equal(df.resolve(ud).shared, false); s.close();
  }
});
test('a chosen folder without the file, or that is not there, is reported and not filled with an empty database', () => {
  const dir = tmp(), ud = tmp(); df.saveChoice(ud, dir); const s = storeLib.create({ userData: ud });
  assert.equal(s.problemWith(df.resolve(ud)), 'missing'); assert.throws(() => s.open(df.resolve(ud)), e => e.why === 'missing'); assert.deepEqual(fs.readdirSync(dir), []);
  fs.rmdirSync(dir); assert.equal(s.problemWith(df.resolve(ud)), 'folder');
});
test('the folder is away for a while: work on the own copy, then add those changes to the folder, once', () => {
  const dir = tmp(), ud = tmp(), pagesOf = f => { const d = new DatabaseSync(f); const r = d.prepare('SELECT * FROM pages ORDER BY id').all(); d.close(); return r; };
  make(ud, 'plan', 'untouched'); fs.copyFileSync(path.join(ud, DB), path.join(dir, DB));
  { const d = new DatabaseSync(path.join(dir, DB)); d.prepare("INSERT INTO pages(title) VALUES('added in the folder')").run(); d.close(); } // id 3 there
  df.saveChoice(ud, dir); fs.renameSync(dir, dir + '-gone');
  let s = storeLib.create({ userData: ud, device: 'laptop' }); assert.equal(s.problemWith(df.resolve(ud)), 'folder');
  s.standIn(); assert.equal(s.where.fallback, true); assert.ok(s.ownCopyDate() instanceof Date);
  s.use(d => { d.prepare("UPDATE pages SET content='<p>new text</p>' WHERE id=1").run(); d.prepare("INSERT INTO pages(title,parent_id) VALUES('made offline',1)").run(); d.prepare("INSERT INTO pages(title,content) VALUES('links','<span data-page-link=\"3\"></span>')").run(); d.prepare("INSERT INTO tasks(title,due) VALUES('call','2026-12-24')").run(); }); s.edited(); s.close();
  assert.equal(df.active(ud).fallback, true, 'the Claude helper uses the same copy meanwhile');
  fs.renameSync(dir + '-gone', dir);
  s = storeLib.create({ userData: ud, device: 'laptop' }); s.open(df.resolve(ud)); assert.ok(s.awayChanges().since);
  assert.deepEqual(s.settleAway(true), { pages: 3, tasks: 1, events: 0 }); assert.equal(s.awayChanges(), null); s.close();
  const p = pagesOf(path.join(dir, DB)); assert.deepEqual(p.map(x => x.title), ['plan', 'untouched', 'added in the folder', 'made offline', 'links']);
  assert.equal(p[0].content, '<p>new text</p>'); assert.equal(p[3].parent_id, 1); assert.match(p[4].content, /data-page-link="4"/, 'links follow the new number');
  assert.equal(old(ud, /^while-away/).length > 0, true);
});
test('changes on both sides are both kept, daily notes are joined, and copies of repeating tasks are not doubled', () => {
  const mk = () => { const d = new DatabaseSync(':memory:'); migrate(d); d.exec("INSERT INTO pages(title,content) VALUES('shared','a'); INSERT INTO pages(kind,day,content,text) VALUES('daily','2026-12-23','<p>1</p>','1'); INSERT INTO tasks(title,due,repeat) VALUES('water','2026-12-22','daily')"); return d; };
  const base = mk(), here = mk(), there = mk();
  here.exec("UPDATE pages SET content='here' WHERE id=1; UPDATE pages SET content='<p>1</p><p>here</p>' WHERE id=2; INSERT INTO tasks(title,due,repeat) VALUES('water','2026-12-23','daily')");
  there.exec("UPDATE pages SET content='there' WHERE id=1; UPDATE pages SET content='<p>1</p><p>there</p>' WHERE id=2; INSERT INTO tasks(title,due,repeat) VALUES('water','2026-12-23','daily')");
  importChanges(base, here, there, 'laptop');
  assert.deepEqual(there.prepare('SELECT title,content FROM pages ORDER BY id').all().map(r => ({ ...r })), [{ title: 'shared', content: 'there' }, { title: '', content: '<p>1</p><p>there</p><p>here</p>' }, { title: 'shared (changed on laptop)', content: 'here' }]);
  assert.equal(there.prepare('SELECT COUNT(*) n FROM tasks').get().n, 2);
});
test('when the chosen folder is gone for good, "use the default" ends it: the next start does not ask again', () => {
  const ud = tmp(); make(ud, 'mine'); df.saveChoice(ud, path.join(ud, 'nowhere')); const s = storeLib.create({ userData: ud });
  s.standIn(); add(s, 'still works'); s.edited(); s.stayHere(); assert.equal(s.where.fallback, undefined); assert.deepEqual(titles(s), ['mine', 'still works']); s.close();
  assert.equal(df.resolve(ud).shared, false); assert.ok(!fs.existsSync(path.join(ud, 'location.json')));
});
test('changes the app makes by itself wait while another device has the data open', () => {
  const dir = tmp(); make(dir, 'x'); const { s } = start({ shared: dir }); assert.equal(s.quiet(), true); df.touchLock(dir, 'phone'); assert.equal(s.quiet(), false); s.close(); assert.ok(fs.existsSync(path.join(dir, 'memoraine.lock')), 'their lock stays');
});

const feed = t => ['BEGIN:VCALENDAR', 'BEGIN:VEVENT', 'UID:' + t, 'SUMMARY:' + t, 'DTSTART:' + new Date(Date.now() + 864e5).toISOString().slice(0, 10).replace(/-/g, '') + 'T100000', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
test('calendar: an unchanged calendar writes nothing, background syncs wait for the other device, and two computers keep their own calendars', async () => {
  const dir = tmp(); make(dir); const { s } = start({ shared: dir }), file = path.join(dir, DB); let quiet = true;
  globalThis.fetch = async url => ({ ok: true, status: 200, text: async () => feed(url.includes('home') ? 'Home' : 'Work') });
  const mk = () => { const f = path.join(tmp(), 'ics.json'); return ics.create({ file: () => f, use: fn => s.use(fn), quiet: () => quiet, onChange() {} }); };
  const events = () => s.use(db => db.prepare("SELECT title FROM events WHERE ext='ics' ORDER BY title").all().map(r => r.title));
  s.use(db => db.prepare("INSERT INTO events(title,start,ext) VALUES('from an older version','2026-12-24T10:00','ics')").run());
  const a = mk(), b = mk(); await a.set('https://x/home.ics'); assert.deepEqual(events(), ['Home']); await b.set('https://x/work.ics'); assert.deepEqual(events(), ['Home', 'Work']);
  const before = fs.readFileSync(file); await a.sync(true); await b.sync(true); await a.sync(); assert.ok(before.equals(fs.readFileSync(file)), 'not one byte changed');
  s.use(db => db.prepare("DELETE FROM events").run()); quiet = false; await a.sync(true); assert.deepEqual(events(), []); quiet = true; await a.sync(true); assert.deepEqual(events(), ['Home']);
  await b.sync(); a.remove(); assert.deepEqual(events(), ['Work']); s.close();
});

test('Claude helper: follows the data to another folder without a restart, and does not keep the file open', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js'), { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const appData = tmp(), ud = path.join(appData, 'memoraine'), dir = tmp(); fs.mkdirSync(ud); make(ud, 'mine');
  const env = { ...process.env, APPDATA: appData }; delete env.MEMORAINE_DB;
  const client = new Client({ name: 'test', version: '0' }); await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve('electron/mcp.cjs')], env }));
  const create = async title => client.callTool({ name: 'create_page', arguments: { title } });
  try {
    await create('before the move');
    const s = storeLib.create({ userData: ud, device: 'laptop' }); s.open(df.resolve(ud)); s.switchTo(dir, 'copy');
    assert.ok(!(await create('after the move')).isError); assert.deepEqual(titles(s), ['mine', 'before the move', 'after the move']);
    s.switchTo(ud, 'copy'); assert.deepEqual(titles(s), ['mine', 'before the move', 'after the move'], 'replacing works while the helper runs'); s.close();
    df.saveChoice(ud, path.join(dir, 'gone')); const r = await create('x'); assert.ok(r.isError); assert.match(r.content[0].text, /not available/);
  } finally { await client.close(); }
});
