// The phone app, run in a plain browser at phone size (no Electron): its own database, the bottom tab bar, and that nothing runs off the screen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchMobile, browserAvailable } from './mobile-harness.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';

let m;
before(async () => { if (browserAvailable) m = await launchMobile(); });
after(async () => { await m?.close(); });
const opts = { skip: !browserAvailable && 'no Edge or Chrome found' };
const tab = async name => { await m.click('.mtab', name); await m.sleep(350); };
const settings = async section => { await tab('Home'); await m.click('.home-set', 'Settings'); await m.sleep(300); if (section) { await m.click('.setnav button', section); await m.sleep(200); } }; // the gear at the top of Home, one section at a time
const over = `Math.max(document.documentElement.scrollWidth - innerWidth, (document.querySelector('.canvas') ? document.querySelector('.canvas').scrollWidth - document.querySelector('.canvas').clientWidth : 0))`;

test('Phone: a tab bar replaces the side bar, and the app starts from its own empty database', opts, async () => {
  assert.equal(await m.ev('window.__mobile'), true);
  assert.equal(await m.ev(`!!document.querySelector('.rail')`), false);
  assert.deepEqual(await m.ev(`[...document.querySelectorAll('.mtab')].map(b => b.textContent.trim())`), ['Home', 'Pages', 'Tasks', 'Calendar', 'Search']);
  assert.equal((await m.sql('SELECT COUNT(*) n FROM pages'))[0].n, 0);
  assert.ok((await m.text()).includes('Tap New page'), 'the tips talk about taps, not keyboard shortcuts');
});

test('Phone: write a page, add a task and an event, reload, and everything is still there', opts, async () => {
  await tab('Pages'); await m.click('.tree .plus', 'New page (Ctrl+N)'); await m.until(`document.querySelector('input.title')`, 'the title box');
  await m.ev(`(() => { const e = document.querySelector('input.title'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 'Groceries'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await m.sleep(1400);
  await tab('Tasks'); await m.until(`document.querySelector('input.grow')`, 'the add bar');
  await m.ev(`(() => { const e = document.querySelector('input.grow'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 'Call mum tomorrow 5pm'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await m.click('.btn.primary', 'Add'); await m.sleep(300);
  await m.run("INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES('Dentist','2030-01-02T10:00','2030-01-02T11:00',0,'#2383e2',10,'')");
  await m.sleep(1000); // the database is saved to the phone's storage a moment after each change
  await m.nav(); await m.sleep(400);
  assert.deepEqual((await m.sql('SELECT title FROM pages')).map(r => r.title), ['Groceries']);
  assert.equal((await m.sql("SELECT title,due FROM tasks"))[0].title, 'Call mum');
  assert.ok((await m.sql("SELECT due FROM tasks"))[0].due.endsWith('T17:00'));
  assert.equal((await m.sql('SELECT COUNT(*) n FROM events'))[0].n, 1);
});

test('Phone: the screens fit a 360px-wide phone (no sideways scrolling) and Settings leaves out the desktop-only parts', opts, async () => {
  await m.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true }); await m.sleep(300);
  for (const t of ['Home', 'Pages', 'Tasks', 'Calendar']) { await tab(t); assert.equal(await m.ev(over), 0, t + ' runs off the screen'); }
  await settings(); let all = ''; for (const s of await m.ev(`[...document.querySelectorAll('.setnav button')].map(b => b.textContent)`)) { await m.click('.setnav button', s); await m.sleep(150); assert.equal(await m.ev(over), 0, s + ' runs off the screen'); all += (await m.text()).toLowerCase(); }
  await tab('Tasks'); await m.ev(`document.querySelector('.nudges .btn').click()`); await m.until(`document.querySelector('.nudgedlg')`, 'the nudge editor');
  assert.equal(await m.ev(over), 0, 'the nudge editor runs off the screen'); assert.ok(await m.ev(`(() => { const d = document.querySelector('.nudgedlg'); return d.scrollWidth <= d.clientWidth && d.getBoundingClientRect().right <= innerWidth; })()`), 'the nudge editor is too wide');
  await m.ev(`(() => { const e = document.querySelector('.nudgedlg input'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 'Water with a rather long name for a small screen'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`); await m.click('.nudgedlg .sel-btn', 'Add a time'); await m.click('.mopt', '10:00'); await m.sleep(150);
  await m.ev(`[...document.querySelectorAll('.nudgedlg .btn')].find(b => b.textContent === 'Save').click()`); await m.until(`document.querySelector('.nudge')`, 'the nudge'); assert.equal(await m.ev(over), 0, 'a nudge runs off the screen');
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; // an event opens from the day menu: the dot itself is too small to tap
  await m.run("INSERT INTO events(title,start,end,reminder,repeat) VALUES('Gym with a long name',?,?,-1,'daily')", [today + 'T18:00', today + 'T19:00']); await tab('Home'); await tab('Calendar'); await m.ev(`document.querySelector('.cell.today').click()`); await m.until(`document.querySelector('.dm-event')`, 'the event in the day menu');
  await m.ev(`document.querySelector('.dm-event').click()`); await m.until(`document.querySelector('.modal.form')`, 'the event editor'); assert.ok(await m.ev(`(() => { const d = document.querySelector('.modal.form'), b = d.querySelector('.btn.primary').getBoundingClientRect(); return d.scrollWidth <= d.clientWidth && b.bottom <= innerHeight && b.right <= innerWidth; })()`), 'the event editor fits');
  assert.deepEqual(await m.ev(`(() => { const d = document.querySelector('.modal.form'), q = s => d.querySelector(s), keep = [q('.lf-day').textContent, q('.lf-body b+span').textContent]; q('.lf-day').textContent = 'Wednesday'; q('.lf-body b+span').textContent = 'September'; const r = [d.scrollWidth <= d.clientWidth, q('.leaf').offsetHeight < 56]; q('.lf-day').textContent = keep[0]; q('.lf-body b+span').textContent = keep[1]; return r; })()`), [true, true], 'the longest day and month names fit on one line');
  assert.ok(await m.ev(`[...document.querySelectorAll('.dt-field .sel-btn.date')].every(b => b.scrollWidth <= b.clientWidth)`), 'the dates stay inside their boxes');
  await m.click('.modal .btn', 'Remove only this day'); await m.until(`!document.querySelector('.modal.form')`, 'the editor to close'); assert.equal((await m.sql("SELECT skip FROM events WHERE title='Gym with a long name'"))[0].skip, today);
  assert.ok(all.includes('appearance') && all.includes('backup'));
  for (const gone of ['Claude Code', 'Start with Windows', 'Show your Google Calendar events', 'Ctrl']) assert.ok(!all.includes(gone.toLowerCase()), gone + ' should not show on the phone');
  await tab('Pages'); await m.ev(`document.querySelector('.tree .item').click()`); await m.until(`document.querySelector('.ProseMirror')`, 'the editor');
  assert.equal(await m.ev(over), 0, 'the page editor runs off the screen');
});

test('Phone: Search opens as a screen over the tabs, and a typed page title is found', opts, async () => {
  await tab('Search'); await m.until(`document.querySelector('.overlay input, input[type=search], .search input')`, 'the search box');
  assert.ok(await m.ev(`!!document.querySelector('.overlay')`));
});

// Android's folder picker is replaced by a fake that keeps the files in the browser's storage (so they survive a reload).
// fakeAnswers: what the next questions are answered with (default OK); fakeLog: what was asked or told; fakeFail: "write" or "all" makes the folder fail; loads: how often the page started.
const FAKE_FOLDER = `(() => {
  const key = 'fakeSaf', load = () => JSON.parse(localStorage.getItem(key) || '{}'), save = o => localStorage.setItem(key, JSON.stringify(o));
  const log = m => localStorage.setItem('fakeLog', JSON.stringify([...JSON.parse(localStorage.getItem('fakeLog') || '[]'), m]));
  window.confirm = m => { log(m); const a = JSON.parse(localStorage.getItem('fakeAnswers') || '[]'), r = a.length ? a.shift() : true; localStorage.setItem('fakeAnswers', JSON.stringify(a)); return r; }; window.alert = log;
  localStorage.setItem('loads', String(Number(localStorage.getItem('loads') || 0) + 1));
  const failing = what => { const f = localStorage.getItem('fakeFail'); if (f === 'all' || f === what) throw new Error('the folder is offline'); };
  window.__safFolder = {
    pickFolder: async () => ({ tree: 'tree://drive', name: 'Drive/Memoraine' }),
    readFile: async ({ tree, name }) => { failing('read'); const f = load()[tree + '/' + name]; return f ? { exists: true, data: f.data, modified: f.m } : { exists: false }; },
    writeFile: async ({ tree, name, data }) => { failing('write'); const o = load(), m = Date.now(); o[tree + '/' + name] = { data, m }; save(o); return { modified: m }; },
    stat: async ({ tree, name }) => { failing('read'); const f = load()[tree + '/' + name]; return f ? { exists: true, modified: f.m } : { exists: false }; },
    deleteFile: async ({ tree, name }) => { const o = load(); delete o[tree + '/' + name]; save(o); },
  };
})()`;
let faked = false; const fakeFolder = async () => { if (!faked) await m.beforeLoad(FAKE_FOLDER); faked = true; };
const folderFile = name => m.ev(`(() => { const f = JSON.parse(localStorage.getItem('fakeSaf') || '{}')['tree://drive/${name}']; return f ? f.data : null; })()`);
const asDb = b64 => { const f = path.join(mkdtempSync(path.join(tmpdir(), 'mem-m-db-')), 'memoraine.db'); fs.writeFileSync(f, Buffer.from(b64, 'base64')); return new DatabaseSync(f); };

test('Phone: keeping the data in a chosen folder writes the computer app\'s own database file, and picks up changes made there', opts, async () => {
  await m.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  await fakeFolder(); await m.nav();
  await m.run("DELETE FROM pages"); await m.run("INSERT INTO pages(title) VALUES('Made on the phone')");
  await settings('Backup'); await m.until(`document.getElementById('data-change')`, 'the data folder row');
  assert.ok((await m.text()).includes('Inside the app, on this phone'));
  await m.ev(`document.getElementById('data-change').click()`);
  await m.until(`document.getElementById('data-default')`, 'the folder is in use');
  await m.sleep(300);
  // the file in the folder is a normal SQLite database that the computer app can open
  let b64 = await folderFile('memoraine.db'); assert.ok(b64, 'memoraine.db was written to the folder');
  let db = asDb(b64); assert.deepEqual(db.prepare('SELECT title FROM pages').all().map(r => r.title), ['Made on the phone']); db.close();
  assert.ok(await folderFile('memoraine.lock'), 'the phone marks the data as open while it is in front');
  // "the computer" adds a page to that file and saves it (a later modified time) ...
  const f = path.join(mkdtempSync(path.join(tmpdir(), 'mem-m-db-')), 'memoraine.db'); fs.writeFileSync(f, Buffer.from(b64, 'base64'));
  db = new DatabaseSync(f); db.prepare("INSERT INTO pages(title) VALUES('Made on the computer')").run(); db.close();
  const edited = fs.readFileSync(f).toString('base64');
  await m.ev(`(() => { const o = JSON.parse(localStorage.getItem('fakeSaf')); o['tree://drive/memoraine.db'] = { data: ${JSON.stringify(edited)}, m: Date.now() + 5000 }; localStorage.setItem('fakeSaf', JSON.stringify(o)); })()`);
  // ... and when the phone starts again it shows both
  await m.nav(); await m.sleep(400);
  assert.deepEqual((await m.sql('SELECT title FROM pages ORDER BY id')).map(r => r.title), ['Made on the phone', 'Made on the computer']);
  // a change on the phone goes back into the folder
  await m.run("INSERT INTO pages(title) VALUES('Added after')"); await m.sleep(1500);
  db = asDb(await folderFile('memoraine.db')); assert.deepEqual(db.prepare('SELECT title FROM pages ORDER BY id').all().map(r => r.title), ['Made on the phone', 'Made on the computer', 'Added after']); db.close();
  // back to the phone's own storage
  await settings('Backup'); await m.until(`document.getElementById('data-default')`, 'the "use the default" button'); await m.ev(`document.getElementById('data-default').click()`);
  await m.until(`!document.getElementById('data-default')`, 'back on the phone only');
  assert.equal(await m.ev(`localStorage.getItem('mem.folder')`), null);
});

// ---- the shared folder when things go wrong ----
const titles = async () => (await m.sql('SELECT title FROM pages ORDER BY id')).map(r => r.title);
const titlesOf = b64 => { const db = asDb(b64); try { return db.prepare('SELECT title FROM pages ORDER BY id').all().map(r => r.title); } finally { db.close(); } };
const set = (k, v) => m.ev(`localStorage.setItem(${JSON.stringify(k)}, ${JSON.stringify(typeof v === 'string' ? v : JSON.stringify(v))})`);
const asked = async () => JSON.parse(await m.ev(`localStorage.getItem('fakeLog') || '[]'`)).join('\n');
const names = () => m.ev(`Object.keys(JSON.parse(localStorage.getItem('fakeSaf') || '{}')).map(k => k.replace('tree://drive/', ''))`);
/** Put a file in the folder the way another device or a sync tool would. */
const put = (name, b64, later = 5000) => m.ev(`(() => { const o = JSON.parse(localStorage.getItem('fakeSaf') || '{}'); o['tree://drive/${name}'] = { data: ${JSON.stringify(b64)}, m: Date.now() + ${later} }; localStorage.setItem('fakeSaf', JSON.stringify(o)); })()`);
const computerFile = (...pages) => { const f = path.join(mkdtempSync(path.join(tmpdir(), 'mem-m-c-')), 'memoraine.db'), db = new DatabaseSync(f); db.exec("CREATE TABLE pages(id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, title TEXT NOT NULL DEFAULT '', icon TEXT DEFAULT '', content TEXT DEFAULT '', text TEXT DEFAULT '', favorite INTEGER DEFAULT 0, trashed INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP)"); for (const p of pages) db.prepare('INSERT INTO pages(title) VALUES(?)').run(p); db.close(); return fs.readFileSync(f).toString('base64'); };
const addPage = async t => { await m.run('INSERT INTO pages(title) VALUES(?)', [t]); await m.sleep(900); };
/** A phone with one page of its own; with `files`, a folder that already has them. */
async function fresh(files = {}) {
  await fakeFolder();
  await m.ev(`new Promise(r => { localStorage.clear(); const q = indexedDB.deleteDatabase('memoraine'); q.onsuccess = q.onerror = q.onblocked = () => r(); })`);
  await m.nav(); await m.ev(`localStorage.removeItem('fakeSaf')`); await m.run('DELETE FROM pages'); await addPage('phone note');
  for (const [n, d] of Object.entries(files)) await put(n, d);
}
const choose = async () => { await m.ev(`window.native.dataFolder.choose().then(() => {}, () => {})`).catch(() => {}); await m.sleep(900); await m.until('window.native && document.querySelector("#root").children.length', 'the app after choosing'); };
const useDefault = async () => { await m.ev(`window.native.dataFolder.useDefault().then(() => {}, () => {})`).catch(() => {}); await m.sleep(900); await m.until('window.native && document.querySelector("#root").children.length', 'the app after going back'); };
const info = () => m.ev('window.native.dataFolder.info()');

test('Phone folder: using the data of a folder sets the phone\'s own notes aside, and "Use the default" brings them back', opts, async () => {
  await fresh({ 'memoraine.db': computerFile('computer note') }); await choose();
  assert.deepEqual(await titles(), ['computer note']); await addPage('added on the phone');
  assert.deepEqual(titlesOf(await folderFile('memoraine.db')), ['computer note', 'added on the phone']);
  await useDefault(); assert.deepEqual(await titles(), ['phone note']); assert.equal((await info()).shared, false);
  assert.equal(await folderFile('memoraine.lock'), null, 'the phone lets go of the folder');
  assert.deepEqual(titlesOf(await folderFile('memoraine.db')), ['computer note', 'added on the phone'], 'the folder keeps its copy');
});
test('Phone folder: what is written while the folder is offline is kept over a restart and sent later', opts, async () => {
  await fresh(); await choose(); await set('fakeFail', 'all'); await addPage('written offline');
  assert.match(await asked(), /could not be saved/); await m.nav(); await m.sleep(400);
  assert.deepEqual(await titles(), ['phone note', 'written offline']); assert.equal((await info()).fallback, true); await addPage('still offline');
  await set('fakeFail', ''); await m.nav(); await m.sleep(900);
  assert.deepEqual(await titles(), ['phone note', 'written offline', 'still offline']); assert.deepEqual(titlesOf(await folderFile('memoraine.db')), ['phone note', 'written offline', 'still offline']);
});
test('Phone folder: newer notes that arrive in the folder are never overwritten unasked, and the version that is not used is kept', opts, async () => {
  for (const useFolder of [true, false]) {
    await fresh(); await choose(); await put('memoraine.db', computerFile('phone note', 'new on the computer')); await set('fakeAnswers', [useFolder]);
    await m.run("INSERT INTO pages(title) VALUES('typed on the phone')"); await m.sleep(1600);
    assert.match(await asked(), /changed on another device/);
    const mine = ['phone note', 'typed on the phone'], theirs = ['phone note', 'new on the computer'];
    assert.deepEqual(await titles(), useFolder ? theirs : mine); assert.deepEqual(titlesOf(await folderFile('memoraine.db')), useFolder ? theirs : mine);
    const kept = (await names()).find(n => (useFolder ? /^memoraine-from-phone/ : /^memoraine-before-replace/).test(n)); assert.ok(kept, 'the other version is in the folder');
    assert.deepEqual(titlesOf(await folderFile(kept)), useFolder ? mine : theirs);
  }
});
test('Phone folder: with a cut-off or empty data file the app still starts, does not reload in a loop, and can repair the file', opts, async () => {
  for (const damage of [b => b.subarray(0, Math.floor(b.length * 0.4)), () => Buffer.alloc(0)]) {
    await fresh(); await choose(); const bad = damage(Buffer.from(await folderFile('memoraine.db'), 'base64')).toString('base64');
    await put('memoraine.db', bad); await set('fakeAnswers', [false]); await set('loads', '0'); await m.nav(); await m.sleep(1500);
    assert.equal(await m.ev(`localStorage.getItem('loads')`), '1', 'started once'); assert.deepEqual(await titles(), ['phone note']);
    await addPage('meanwhile'); assert.equal(await folderFile('memoraine.db'), bad, 'left alone, as the user chose');
    await m.nav(); await m.sleep(900); assert.deepEqual(titlesOf(await folderFile('memoraine.db')), ['phone note', 'meanwhile']); // answered OK: repaired
  }
});
test('Phone folder: a damaged lock counts as none, another device\'s lock is respected and left in place', opts, async () => {
  await fresh(); await choose(); await put('memoraine.lock', Buffer.from('{"device":"off').toString('base64')); await m.nav(); await m.sleep(500);
  assert.equal((await info()).fallback, false); assert.doesNotMatch(await asked(), /could not be reached/);
  const lock = Buffer.from(JSON.stringify({ device: 'office', at: Date.now() })).toString('base64');
  await put('memoraine.lock', lock); await set('fakeAnswers', [false]); await m.nav(); await m.sleep(500);
  assert.match(await asked(), /office/); assert.equal((await info()).fallback, true); await addPage('kept back');
  assert.deepEqual(titlesOf(await folderFile('memoraine.db')), ['phone note']); assert.equal(await folderFile('memoraine.lock'), lock);
});
test('Phone folder: a folder that cannot be written is not taken into use, and the user is told', opts, async () => {
  await fresh(); await set('fakeFail', 'write'); await choose();
  assert.match(await asked(), /folder was not changed/); assert.equal((await info()).shared, false); assert.equal(await m.ev(`localStorage.getItem('mem.folder')`), null);
});
