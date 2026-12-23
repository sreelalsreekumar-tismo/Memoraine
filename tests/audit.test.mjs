// Regression tests for bugs found in the full audit.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { freshApp, migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create } = require('../electron/mcp-tools.cjs');
const { parseIcs, expand } = require('../electron/ics.cjs');
const { check } = require('../electron/reminders.cjs');
const BS = String.fromCharCode(92);
const src = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');

// ---- month-end repeats ----
test('monthly and yearly repeats stay inside short months instead of spilling over', async () => {
  const { api } = await freshApp();
  assert.equal(api.nextRepeat('2026-01-31', 'monthly'), '2026-02-28');
  assert.equal(api.nextRepeat('2028-01-31', 'monthly'), '2028-02-29');
  assert.equal(api.nextRepeat('2026-03-31', 'monthly'), '2026-04-30');
  assert.equal(api.nextRepeat('2026-12-31', 'monthly'), '2027-01-31');
  assert.equal(api.nextRepeat('2028-02-29', 'yearly'), '2029-02-28');
  assert.equal(api.nextRepeat('2026-06-15T09:30', 'monthly'), '2026-07-15T09:30'); // keeps the time
  assert.equal(api.nextRepeat('2026-06-15', 'daily'), '2026-06-16');
  assert.equal(api.nextRepeat('2026-12-31', 'weekly'), '2027-01-07');
});

// ---- repeating tasks ----
test('finishing a repeating task keeps its notes and priority on the next copy', async () => {
  const { api, q, db } = await freshApp();
  db.prepare("INSERT INTO tasks(title,notes,due,priority,repeat) VALUES('Report','bring the form','2026-12-09',2,'weekly')").run();
  await api.toggleTask(q('SELECT * FROM tasks')[0]);
  const next = q("SELECT * FROM tasks WHERE status!='done'")[0];
  assert.equal(next.notes, 'bring the form'); assert.equal(next.priority, 2); assert.equal(next.due, '2026-12-16');
});

test('tick, untick, tick again leaves one waiting copy, not two', async () => {
  const { api, q, db } = await freshApp();
  db.prepare("INSERT INTO tasks(title,due,repeat) VALUES('Standup','2026-12-09','daily')").run();
  const get = () => q("SELECT * FROM tasks WHERE title='Standup' ORDER BY id")[0];
  await api.toggleTask(get()); await api.toggleTask(get()); await api.toggleTask(get());
  assert.equal(q("SELECT * FROM tasks WHERE status!='done'").length, 1);
});

test('a task without a due date does not repeat, and a plain task creates nothing', async () => {
  const { api, q, db } = await freshApp();
  db.prepare("INSERT INTO tasks(title,repeat) VALUES('No date','daily')").run();
  db.prepare("INSERT INTO tasks(title,due) VALUES('Once','2026-12-09')").run();
  for (const t of q('SELECT * FROM tasks')) await api.toggleTask(t);
  assert.equal(q('SELECT * FROM tasks').length, 2);
});

test('the board drop and the editor both go through the shared repeat logic', () => {
  const tasks = src('src/components/Tasks.tsx');
  assert.match(tasks, /k === 'done' && t\.status !== 'done'\) return toggleTask\(t\)/);
  assert.match(tasks, /queueNext\(/);
  assert.doesNotMatch(tasks, /nextRepeat/);
});

test('Ctrl+Shift+F is left to Focus mode (the Tasks search box only takes Ctrl+F)', () => {
  assert.match(src('src/components/Tasks.tsx'), /!e\.shiftKey && e\.key\.toLowerCase\(\) === 'f'/);
});

// ---- multi-day events ----
test('an event that runs over several days shows on each of them', async () => {
  const { api } = await freshApp();
  const ev = { id: 1, title: 'Trip', start: '2026-12-07T09:00', end: '2026-12-09T17:00', all_day: 0, color: '', reminder: 10, repeat: '' };
  const on = d => api.occurs(ev, new Date(d + 'T00:00:00'));
  assert.deepEqual(['2026-12-06', '2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10'].map(on), [false, true, true, true, false]);
  assert.equal(api.occurs({ ...ev, end: '2026-12-07T10:00' }, new Date('2026-12-08T00:00:00')), false);
});

// ---- Trash ----
test('restoring a subpage while its parent is still in the Trash brings it back at the top level', async () => {
  const { api, q, page } = await freshApp();
  const parent = page('Parent'), child = page('Child', { parent_id: parent });
  await api.trashPage(child); await api.trashPage(parent);
  await api.restorePage(child);
  const c = q('SELECT * FROM pages WHERE id=?', [child])[0];
  assert.equal(c.trashed, 0); assert.equal(c.parent_id, null);
  assert.equal(q('SELECT trashed FROM pages WHERE id=?', [parent])[0].trashed, 1);
});

test('days left in the Trash is always between 0 and 30, even for odd values', async () => {
  const { api } = await freshApp();
  assert.equal(api.daysLeft('2099-01-01 00:00:00'), 30);
  assert.equal(api.daysLeft('garbage'), 30);
  assert.equal(api.daysLeft(null), 30);
  assert.equal(api.daysLeft('2000-01-01 00:00:00'), 0);
});

// ---- search ----
test('searching treats % and _ as ordinary characters', () => {
  const s = src('src/components/Search.tsx');
  assert.match(s, /ESCAPE/);
  assert.ok(s.includes('[' + BS + BS + '%_]'));
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO pages(title,text) VALUES('Sale','100% off'),('Plain','nothing here')").run();
  const esc = q => `%${q.replace(/[\\%_]/g, '\\$&')}%`;
  const hit = q => db.prepare("SELECT title FROM pages WHERE text LIKE ? ESCAPE '\\'").all(esc(q)).map(r => r.title);
  assert.deepEqual(hit('100%'), ['Sale']); assert.deepEqual(hit('%'), ['Sale']); assert.deepEqual(hit('_'), []);
});

// ---- Toast ----
test('the toast timer does not restart when the app re-renders', () => {
  const t = src('src/components/Toast.tsx');
  assert.match(t, /\}, \[toast\]\);/);
  assert.doesNotMatch(t, /\[toast, close\]/);
});

// ---- editor autosave ----
test('autosave keeps a separate "unsaved" flag, so leaving a saved page does not save it again', () => {
  const p = src('src/components/PageView.tsx');
  assert.match(p, /dirty = useRef\(false\)/);
  assert.match(p, /if \(dirty\.current\) \{ clearTimeout\(timer\.current\); save\(\); \}/);
  assert.match(p, /absorb\(\); \/\/ merges text added elsewhere/);
});

test('markdown export turns &amp; &lt; &gt; back into text and numbers ordered lists', () => {
  const p = src('src/components/PageView.tsx');
  assert.match(p, /h = unesc\(h\)/);
  assert.match(p, /listsToMarkdown\(h\)/);
});

// ---- Escape in modals ----
test('Esc inside Search or the shortcuts list does not also leave Focus mode', () => {
  assert.match(src('src/App.tsx'), /k === 'escape' && focus && !e\.defaultPrevented && !searching && !showKeys/);
});

// ---- MCP ----
test('MCP rejects days that do not exist', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); const t = create(db);
  for (const bad of ['2026-02-30', '2026-02-31', '2026-13-01', '2026-04-31', 'tomorrow']) assert.throws(() => t.getDailyNote(bad), /YYYY-MM-DD/, bad);
  assert.throws(() => t.appendDailyNote('2026-02-30', 'x'), /YYYY-MM-DD/);
  assert.doesNotThrow(() => t.getDailyNote('2028-02-29'));
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pages WHERE kind='daily'").get().n, 0);
});

test('MCP complete_task keeps notes, repeats month-end safely, and never queues a duplicate', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); const t = create(db);
  const { id } = t.addTask({ title: 'Rent', due: '2026-01-31', repeat: 'monthly', notes: 'transfer' });
  const done = t.completeTask(id);
  const next = db.prepare('SELECT * FROM tasks WHERE id=?').get(done.next_task_id);
  assert.equal(next.due, '2026-02-28'); assert.equal(next.notes, 'transfer');
  assert.equal(t.completeTask(id).already, true);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks WHERE status!='done'").get().n, 1);
});

// ---- ICS ----
const feed = (...ev) => ['BEGIN:VCALENDAR', ...ev.flat(), 'END:VCALENDAR'].join('\r\n');
const vevent = lines => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const win = (a, b) => [new Date(a[0], a[1] - 1, a[2]).getTime(), new Date(b[0], b[1] - 1, b[2]).getTime()];

test('a reminder (VALARM) inside an event does not replace the event title', () => {
  const [from, to] = win([2026, 12, 1], [2026, 12, 31]);
  const rows = expand(parseIcs(feed(vevent(['UID:a', 'SUMMARY:Real', 'DTSTART:20261209T100000', 'BEGIN:VALARM', 'SUMMARY:Alarm text', 'END:VALARM']))), from, to);
  assert.deepEqual(rows.map(r => r.title), ['Real']);
});

test('UNTIL given as a date includes that day and nothing after it', () => {
  const [from, to] = win([2026, 1, 1], [2026, 2, 1]);
  const rows = expand(parseIcs(feed(vevent(['UID:b', 'SUMMARY:Daily', 'DTSTART;VALUE=DATE:20260105', 'RRULE:FREQ=DAILY;UNTIL=20260107']))), from, to);
  assert.deepEqual(rows.map(r => r.start), ['2026-01-05', '2026-01-06', '2026-01-07']);
});

test('escaped characters in a title: n after an escaped backslash stays, commas and semicolons unescape', () => {
  const [from, to] = win([2026, 12, 1], [2026, 12, 31]);
  const title = rows => rows[0].title;
  const text = 'SUMMARY:C:' + BS + BS + 'new folder' + BS + ', ok' + BS + ';' + BS + 'nline';
  assert.equal(title(expand(parseIcs(feed(vevent(['UID:c', text, 'DTSTART:20261209T100000']))), from, to)), 'C:' + BS + 'new folder, ok; line');
});

test('a repeat rule we cannot expand (hourly) still shows the first event', () => {
  const [from, to] = win([2026, 12, 1], [2026, 12, 31]);
  const rows = expand(parseIcs(feed(vevent(['UID:d', 'SUMMARY:Hourly', 'DTSTART:20261209T100000', 'RRULE:FREQ=HOURLY;COUNT=3']))), from, to);
  assert.equal(rows.length, 1);
});

test('the feed size cap keeps the events nearest to today', () => {
  assert.match(src('electron/ics.cjs'), /sort\(\(a, b\) => Math\.abs\(rowMs\(a\.start\) - now\)/);
});

// ---- main process ----
test('the app database waits for a busy file, links never open inside the app window, and auto-start is read back with its arguments', () => {
  const m = src('electron/main.cjs');
  assert.match(src('electron/store.cjs'), /PRAGMA busy_timeout/); assert.match(src('electron/datafolder.cjs'), /PRAGMA busy_timeout/);
  assert.match(m, /setWindowOpenHandler/); assert.match(m, /will-navigate/);
  assert.equal((m.match(/getLoginItemSettings\(\)/g) || []).length, 0);
});

// ---- reminders ----
const D = '2026-12-09', at = hhmm => new Date(`${D}T${hhmm}:00`);
test('all-day events and date-only tasks still remind you when the computer starts late in the day', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO events(title,start,all_day,color,reminder) VALUES('Holiday',?,1,'#2f7f73',10)").run(D);
  db.prepare("INSERT INTO tasks(title,due) VALUES('Pay rent',?)").run(D);
  const fired = new Set();
  assert.deepEqual(check(db, at('14:30'), fired).map(n => n.title).sort(), ['Holiday', 'Pay rent']);
  assert.deepEqual(check(db, at('14:31'), fired), []); // only once
});
test('a timed event or task is still quiet once its few minutes are over', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO tasks(title,due) VALUES('Call',?)").run(D + 'T09:00');
  assert.deepEqual(check(db, at('14:30'), new Set()), []);
});

test('the Start with Windows switch removes the old start-up entry, so turning it off really stops the app starting', () => {
  const m = src('electron/main.cjs');
  assert.match(m, /LEGACY_LOGIN = 'electron\.app\.Memoraine'/);
  assert.match(m, /function setAutostart\(on\) \{\n  dropLegacyAutostart\(\);/);
  assert.match(m, /i\.checked = setAutostart\(i\.checked\)/); // the tray menu uses the same path
  assert.match(m, /if \(!app\.isPackaged\) return false/); // a development run never edits the registry
});

test('a fresh install turns Start with Windows on once; an existing install (it already has a database) is left as it was', () => {
  const m = src('electron/main.cjs');
  assert.match(m, /firstRun = !fs\.existsSync\(file\);\n/);
  assert.ok(m.indexOf('firstRun = !fs.existsSync(file)') < m.indexOf('store.open(where)'), 'decided before the database is created');
  assert.match(m, /if \(where\.shared\) firstRun = false/); // a shared folder that has not synced yet is not a fresh install
  assert.match(m, /if \(firstRun && app\.isPackaged\) \{ try \{ setAutostart\(true\)/);
  assert.equal((m.match(/setAutostart\(true\)/g) || []).length, 1); // nothing else ever forces it back on
});
