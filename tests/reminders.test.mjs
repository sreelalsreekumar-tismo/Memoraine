import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const { check } = createRequire(import.meta.url)('../electron/reminders.cjs');

const today = '2026-12-09';
const at = hhmm => new Date(`${today}T${hhmm}:00`);
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };
const task = (db, title, due, status = 'todo') => Number(db.prepare('INSERT INTO tasks(title,due,status) VALUES(?,?,?)').run(title, due, status).lastInsertRowid);
const event = (db, title, start, reminder = 10) => db.prepare('INSERT INTO events(title,start,reminder) VALUES(?,?,?)').run(title, start, reminder);

test('a task with a time pops up 10 minutes before by default, like a calendar event', () => {
  const db = fresh(), fired = new Set(); task(db, 'Call the bank', `${today}T14:30`);
  assert.deepEqual(check(db, at('14:19'), fired), []);              // too early
  const n = check(db, at('14:20'), fired);
  assert.equal(n.length, 1); assert.equal(n[0].title, 'Call the bank'); assert.equal(n[0].sub, 'Due in 10 min, at 14:30');
});

test('the early-warning setting is honoured: at the time, or 5, 15, 30 minutes before', () => {
  for (const [lead, first] of [[0, '14:30'], [5, '14:25'], [15, '14:15'], [30, '14:00']]) {
    const db = fresh(), fired = new Set(); task(db, 't', `${today}T14:30`);
    const justBefore = new Date(at(first).getTime() - 60000);
    assert.equal(check(db, justBefore, fired, lead).length, 0, `lead ${lead}: not before ${first}`);
    assert.equal(check(db, at(first), fired, lead).length, 1, `lead ${lead}: fires at ${first}`);
  }
});

test('it says "Due now" at the time, and only pops up once', () => {
  const db = fresh(), fired = new Set(); task(db, 'Standup notes', `${today}T09:00`);
  assert.equal(check(db, at('09:00'), fired, 0)[0].sub, 'Due now, 09:00');
  assert.deepEqual(check(db, at('09:00'), fired, 0), []); assert.deepEqual(check(db, at('09:02'), fired, 0), []);
});

test('a task with only a date reminds at 9:00 that day, whatever the early-warning setting', () => {
  const db = fresh(), fired = new Set(); task(db, 'Pay rent', today);
  assert.deepEqual(check(db, at('08:50'), fired, 30), []);
  assert.equal(check(db, at('09:00'), fired, 30)[0].sub, 'Task due today');
});

test('still fires if the computer woke up a few minutes late, but not much later', () => {
  const db = fresh(); task(db, 'late', `${today}T10:00`);
  assert.equal(check(db, at('10:04'), new Set(), 10).length, 1);
  assert.equal(check(db, at('10:06'), new Set(), 10).length, 0);
});

test('finished tasks, other days and tasks without a due date stay quiet', () => {
  const db = fresh(), fired = new Set();
  task(db, 'done', `${today}T10:00`, 'done'); task(db, 'tomorrow', '2026-12-10T10:00'); task(db, 'someday', null);
  assert.deepEqual(check(db, at('10:00'), fired, 0), []);
});

test('a task that is ticked off before the pop-up never pops up', () => {
  const db = fresh(), fired = new Set(); const id = task(db, 'x', `${today}T10:00`);
  db.prepare("UPDATE tasks SET status='done' WHERE id=?").run(id);
  assert.deepEqual(check(db, at('09:55'), fired, 10), []);
});

test('several tasks and an event in the same minute each get their own pop-up', () => {
  const db = fresh(), fired = new Set();
  task(db, 'one', `${today}T10:10`); task(db, 'two', `${today}T10:10`); event(db, 'Meeting', `${today}T10:10`, 10);
  assert.deepEqual(check(db, at('10:00'), fired, 10).map(n => n.title).sort(), ['Meeting', 'one', 'two']);
});

test('the next day starts fresh, so a repeating task can pop up again', () => {
  const db = fresh(), fired = new Set(); task(db, 'daily', `${today}T10:00`);
  check(db, at('10:00'), fired, 0); assert.ok([...fired].length === 1);
  const tomorrow = new Date('2026-12-10T08:00:00'); check(db, tomorrow, fired, 0);
  assert.deepEqual([...fired].filter(k => k.endsWith(today)), []);
});

test('an unknown early-warning value falls back to 10 minutes', () => {
  const db = fresh(); task(db, 't', `${today}T12:00`);
  assert.equal(check(db, at('11:50'), new Set(), 999).length, 1);
});

test('events are unchanged: they still pop up at their own reminder time, and reminders off stay off', () => {
  const db = fresh(); event(db, 'Lecture', `${today}T14:00`, 15); event(db, 'Quiet', `${today}T14:00`, -1);
  assert.deepEqual(check(db, at('13:45'), new Set()).map(n => n.title), ['Lecture']);
});

test('the pop-up follows the app theme', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../electron/toast.html', import.meta.url), 'utf8');
  assert.match(html, /data-theme=dark/);
  assert.match(html, /background:var\(--bg\)/);
  assert.doesNotMatch(html, /rgba\(30,29,26/);
  assert.doesNotMatch(html, /box-shadow/, 'a shadow is cut off by the edge of the small window and shows as a grey box');
});

test('the time a date-only task reminds you can be changed; an unknown value falls back to 9:00', () => {
  const db = fresh(); task(db, 'Pay rent', today);
  assert.deepEqual(check(db, at('07:59'), new Set(), 10, '08:00'), []);
  assert.equal(check(db, at('08:00'), new Set(), 10, '08:00')[0].sub, 'Task due today');
  assert.deepEqual(check(db, at('08:30'), new Set(), 10, '12:00'), []);   // not yet 12:00
  assert.deepEqual(check(db, at('08:00'), new Set(), 10, '03:33'), []);   // invalid -> 9:00
  assert.equal(check(db, at('09:00'), new Set(), 10, '03:33').length, 1);
});

test('a task with a time ignores the date-only reminder time', () => {
  const db = fresh(); task(db, 'Call', `${today}T15:00`);
  assert.equal(check(db, at('14:50'), new Set(), 10, '06:00').length, 1);
});

test('the pop-up opens from its middle and folds back to it, also after a click or a snooze', async () => {
  const fs = await import('node:fs'), html = fs.readFileSync(new URL('../electron/toast.html', import.meta.url), 'utf8');
  assert.match(html, /@keyframes open\{0%\{width:2px/); assert.match(html, /@keyframes fold\{.*100%\{width:2px/);
  assert.match(html, /leave\(\(\)=>window\.toast\.click\(\)\)/); assert.match(html, /leave\(\(\)=>window\.toast\.snooze\(/);
  assert.match(html, /prefers-reduced-motion/);
  // the time moves from the text to the leaf, for every wording that reminders.cjs uses; the morning brief keeps its sentence
  const re = new RegExp(html.match(/const m=\/(.+)\/\.exec/)[1]);
  for (const [sub, text] of [['Starts in 5 min, at 10:00', 'Starts in 5 min'], ['Starting now, 10:00', 'Starting now'], ['Due in 10 min, at 10:00', 'Due in 10 min'], ['Due now, 10:00', 'Due now'], ['Reminder at 10:00', 'Reminder']]) assert.deepEqual(re.exec(sub)?.slice(1), [text, '10:00'], sub);
  assert.equal(re.exec('2 events, first at 09:30'), null); assert.equal(re.exec('Task due today'), null);
});
