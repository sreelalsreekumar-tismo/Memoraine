// Regression tests for the second code review.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { freshApp, migrate } from './helpers.mjs';
import { listsToMarkdown } from '../src/markdown.ts';
const require = createRequire(import.meta.url);
const { create } = require('../electron/mcp-tools.cjs');
const { check } = require('../electron/reminders.cjs');
const { parseIcs, expand } = require('../electron/ics.cjs');
const src = f => readFileSync(f, 'utf8').replace(/\r\n/g, '\n');
const d = s => new Date(s + 'T00:00:00');

// ---- month-end repeats keep their anchor day ----
test('a monthly task started on the 31st returns to the 31st after a short month', async () => {
  const { api, q, db } = await freshApp();
  db.prepare("INSERT INTO tasks(title,due,repeat) VALUES('Rent','2026-01-31','monthly')").run();
  const dues = [];
  for (let i = 0; i < 4; i++) {
    const open = q("SELECT * FROM tasks WHERE status!='done'")[0];
    await api.toggleTask(open); dues.push(q("SELECT due FROM tasks WHERE status!='done'")[0].due);
  }
  assert.deepEqual(dues, ['2026-02-28', '2026-03-31', '2026-04-30', '2026-05-31']);
});
test('a yearly task from Feb 29 returns to Feb 29 in the next leap year', async () => {
  const { api } = await freshApp();
  assert.equal(api.nextRepeat('2029-02-28', 'yearly', '2028-02-29'), '2030-02-28');
  assert.equal(api.nextRepeat('2031-02-28', 'yearly', '2028-02-29'), '2032-02-29');
  assert.equal(api.nextRepeat('2026-02-28', 'monthly'), '2026-03-28'); // without an anchor it follows the date it was given
});
test('the MCP helper uses the same anchor rule', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); const t = create(db);
  let id = t.addTask({ title: 'Rent', due: '2026-01-31', repeat: 'monthly' }).id; const dues = [];
  for (let i = 0; i < 3; i++) { id = t.completeTask(id).next_task_id; dues.push(db.prepare('SELECT due FROM tasks WHERE id=?').get(id).due); }
  assert.deepEqual(dues, ['2026-02-28', '2026-03-31', '2026-04-30']);
});
test('editing a repeating task\'s date or repeat starts a new series (the anchor is cleared)', () => {
  const t = src('src/components/Tasks.tsx');
  assert.match(t, /anchor=''/); assert.match(t, /anchor: moved \? '' : t\.anchor/);
});
test('the database upgrade adds the anchor column to old databases, and twice is harmless', () => {
  const db = new DatabaseSync(':memory:');
  db.exec('CREATE TABLE tasks(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT DEFAULT \'\', due TEXT, priority INTEGER DEFAULT 0, status TEXT DEFAULT \'todo\', repeat TEXT DEFAULT \'\', parent_id INTEGER, created_at TEXT)');
  migrate(db); migrate(db);
  assert.ok(db.prepare('PRAGMA table_info(tasks)').all().some(c => c.name === 'anchor'));
});

// ---- repeating events in short months ----
test('a monthly event on the 31st shows on the last day of shorter months, a yearly Feb 29 on Feb 28', async () => {
  const { api } = await freshApp();
  const m = { id: 1, title: 'Bill', start: '2026-01-31T09:00', end: null, all_day: 0, color: '', reminder: 10, repeat: 'monthly' };
  assert.equal(api.occurs(m, d('2026-02-28')), true); assert.equal(api.occurs(m, d('2026-02-27')), false);
  assert.equal(api.occurs(m, d('2026-04-30')), true); assert.equal(api.occurs(m, d('2026-03-31')), true);
  assert.equal(api.occurs(m, d('2026-03-30')), false);
  const y = { ...m, start: '2028-02-29T09:00', repeat: 'yearly' };
  assert.equal(api.occurs(y, d('2029-02-28')), true); assert.equal(api.occurs(y, d('2032-02-29')), true); assert.equal(api.occurs(y, d('2029-03-01')), false);
});
test('the reminder agrees: a monthly 31st event reminds on Feb 28', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO events(title,start,reminder,repeat) VALUES('Bill','2026-01-31T09:00',10,'monthly')").run();
  assert.equal(check(db, new Date('2026-02-28T08:55:00'), new Set()).length, 1);
  assert.equal(check(db, new Date('2026-02-27T08:55:00'), new Set()).length, 0);
});
test('the MCP calendar list agrees as well', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); const t = create(db);
  t.addEvent({ title: 'Bill', start: '2026-01-31T09:00', repeat: 'monthly' });
  const days = t.listEvents('2026-02-01', '2026-02-28').map(e => e.date ?? e.start);
  assert.equal(days.length, 1); assert.match(String(days[0]), /2026-02-28/);
});

// ---- multi-day events ending at midnight ----
test('an event that ends at exactly 00:00 does not spill onto the next day', async () => {
  const { api } = await freshApp();
  const e = { id: 1, title: 'Night', start: '2026-05-01T22:00', end: '2026-05-02T00:00', all_day: 0, color: '', reminder: 10, repeat: '' };
  assert.equal(api.occurs(e, d('2026-05-01')), true); assert.equal(api.occurs(e, d('2026-05-02')), false);
  const long = { ...e, start: '2026-05-01T09:00', end: '2026-05-03T00:00' };
  assert.deepEqual(['2026-05-01', '2026-05-02', '2026-05-03'].map(k => api.occurs(long, d(k))), [true, true, false]);
  assert.equal(api.occurs({ ...e, end: '2026-05-02T00:01' }, d('2026-05-02')), true);
});

// ---- autosave: typing is never thrown away ----
test('the editor keeps unsaved typing when the stored page changed in some other way', () => {
  const p = src('src/components/PageView.tsx');
  assert.match(p, /else if \(pending\) \{/);
  assert.match(p, /unsaved typing, which always wins/);
});

// ---- ICS ----
const feed = (...ev) => ['BEGIN:VCALENDAR', ...ev.flat(), 'END:VCALENDAR'].join('\r\n');
const vevent = lines => ['BEGIN:VEVENT', ...lines, 'END:VEVENT'];
const win = (a, b) => [new Date(a[0], a[1] - 1, a[2]).getTime(), new Date(b[0], b[1] - 1, b[2]).getTime()];
test('EXDATE removes the excluded day of a repeat (and of one we cannot expand)', () => {
  const [from, to] = win([2026, 12, 1], [2026, 12, 31]);
  const days = lines => expand(parseIcs(feed(vevent(lines))), from, to).map(r => r.start.slice(0, 10));
  assert.deepEqual(days(['UID:a', 'SUMMARY:G', 'DTSTART:20261201T180000', 'RRULE:FREQ=DAILY;COUNT=3', 'EXDATE:20261202T180000']), ['2026-12-01', '2026-12-03']);
  assert.deepEqual(days(['UID:b', 'SUMMARY:H', 'DTSTART:20261201T180000', 'RRULE:FREQ=HOURLY;COUNT=3', 'EXDATE:20261201T180000']), []);
  assert.deepEqual(days(['UID:c', 'SUMMARY:H', 'DTSTART:20261201T180000', 'RRULE:FREQ=HOURLY;COUNT=3']), ['2026-12-01']);
});
test('a huge feed is cut to the events nearest today, then kept in date order', () => {
  const s = src('electron/ics.cjs');
  assert.match(s, /rowMs\(a\.start\) - now/); assert.match(s, /\.slice\(0, 5000\)\.sort\(/);
  assert.match(s, /start\.length === 10 \? start \+ 'T00:00:00' : start/);
});

// ---- Markdown export of lists ----
test('lists become Markdown: bullets, numbers, task items and nested lists', () => {
  assert.equal(listsToMarkdown('<ul><li><p>a</p></li><li><p>b</p></li></ul>'), '- a\n- b\n\n');
  assert.equal(listsToMarkdown('<ol><li><p>one</p></li><li><p>two</p></li></ol>'), '1. one\n2. two\n\n');
  assert.equal(listsToMarkdown('<ul data-type="taskList"><li data-checked="true" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>done</p></div></li><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>todo</p></div></li></ul>'),
    '- [x] done\n- [ ] todo\n\n');
});
test('nested lists keep their numbering and indent, and the text after the list survives', () => {
  const html = '<p>Intro</p><ol><li><p>first</p><ol><li><p>inner a</p></li><li><p>inner b</p></li></ol></li><li><p>second</p><ul><li><p>bullet</p></li></ul></li></ol><p>After</p>';
  assert.equal(listsToMarkdown(html), '<p>Intro</p>1. first\n   1. inner a\n   2. inner b\n2. second\n   - bullet\n\n<p>After</p>');
});
test('a list item with two paragraphs or a line break stays one item, and outside text is untouched', () => {
  assert.equal(listsToMarkdown('<ul><li><p>one</p><p>more</p></li><li><p>two</p></li></ul>'), '- one more\n- two\n\n');
  assert.equal(listsToMarkdown('<h1>T</h1><p>no list</p>'), '<h1>T</h1><p>no list</p>');
  assert.equal(listsToMarkdown(''), '');
});
test('bold and code inside list items are kept (they are converted before the lists)', () => {
  const p = src('src/components/PageView.tsx');
  assert.ok(p.indexOf("'**$1**'") < p.indexOf('listsToMarkdown(h)'));
});
