import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate, freshApp } from './helpers.mjs';
import { parseQuickTask as p } from '../src/nlp.ts';
const require = createRequire(import.meta.url);
const R = require('../electron/repeat.cjs');
const { create: createTools } = require('../electron/mcp-tools.cjs');

test('normRepeat: weekdays, weekends, sorted days; seven days is daily; junk is rejected', () => {
  assert.equal(R.normRepeat('weekdays'), 'days:1,2,3,4,5'); assert.equal(R.normRepeat('weekends'), 'days:0,6');
  assert.equal(R.normRepeat('days:5,1,3,3'), 'days:1,3,5'); assert.equal(R.normRepeat('days:0,1,2,3,4,5,6'), 'daily');
  assert.equal(R.normRepeat('days:'), ''); assert.equal(R.normRepeat(''), ''); assert.equal(R.normRepeat('fortnightly'), null);
});
test('nextRepeat on chosen days skips the others and wraps over the weekend (the app and the server agree)', async () => {
  const { api } = await freshApp();
  for (const [from, rule, want] of [['2026-12-25', 'days:1,2,3,4,5', '2026-12-28'], ['2026-12-23', 'days:1,3,5', '2026-12-25'], ['2026-12-27', 'days:0,6', '2026-12-28'.replace('28', '27') && '2027-01-02'], ['2026-12-23T09:30', 'days:1,4', '2026-12-24T09:30']]) {
    assert.equal(R.nextRepeat(from, rule), want, from + ' ' + rule); assert.equal(api.nextRepeat(from, rule), want);
  }
});
test('events on chosen days occur only on those days', async () => {
  const { api } = await freshApp();
  const ev = { id: 1, title: 'x', start: '2026-12-21T09:00', end: null, all_day: 0, color: '', reminder: 10, repeat: 'days:1,3' };
  const on = d => api.occurs(ev, new Date(2026, 11, d));
  assert.deepEqual([21, 22, 23, 24, 28, 30].map(on), [true, false, true, false, true, true]);
});
test('rollForward: a missed daily task keeps the series going up to today, and skipping never leaves a gap', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO tasks(title,due,repeat) VALUES('Stretch','2026-12-20','daily')").run();
  assert.equal(R.rollForward(db, '2026-12-23'), 3);
  assert.deepEqual(db.prepare('SELECT due FROM tasks ORDER BY due').all().map(r => r.due), ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23']);
  assert.equal(R.rollForward(db, '2026-12-23'), 0); // nothing more to add
  db.prepare("DELETE FROM tasks WHERE due<'2026-12-23'").run(); // the user skipped the missed ones
  assert.equal(db.prepare('SELECT COUNT(*) n FROM tasks').get().n, 1);
});
test('rollForward on weekdays does not make weekend tasks, and ignores done or non-repeating tasks', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO tasks(title,due,repeat) VALUES('Standup','2026-12-24','days:1,2,3,4,5')").run(); // Thursday
  db.prepare("INSERT INTO tasks(title,due,repeat,status) VALUES('Old','2026-12-01','daily','done')").run();
  db.prepare("INSERT INTO tasks(title,due) VALUES('Once','2026-12-01')").run();
  R.rollForward(db, '2026-12-29');
  assert.deepEqual(db.prepare("SELECT due FROM tasks WHERE title='Standup' ORDER BY due").all().map(r => r.due), ['2026-12-24', '2026-12-25', '2026-12-28', '2026-12-29']);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM tasks WHERE title IN ('Old','Once')").get().n, 2);
});
test('MCP: add_task accepts weekdays / days:…, and rejects nonsense; completing makes the next chosen day', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  const t = createTools(db);
  const { id } = t.addTask({ title: 'Gym', due: '2026-12-23', repeat: 'days:5,1,3' });
  assert.equal(db.prepare('SELECT repeat FROM tasks WHERE id=?').get(id).repeat, 'days:1,3,5');
  assert.equal(db.prepare('SELECT repeat FROM tasks WHERE id=?').get(t.addTask({ title: 'S', repeat: 'weekdays' }).id).repeat, 'days:1,2,3,4,5');
  assert.throws(() => t.addTask({ title: 'Bad', repeat: 'fortnightly' }), /repeat must be/);
  t.completeTask(id);
  assert.ok(db.prepare("SELECT 1 x FROM tasks WHERE title='Gym' AND due='2026-12-25' AND status='todo'").get());
});
test('quick task words: every weekday / weekend / mon wed fri / monday and thursday', () => {
  const n = new Date(2026, 11, 23, 10); // a Wednesday
  assert.deepEqual([p('standup every weekday 9am', n).repeat, p('standup every weekday 9am', n).title], ['days:1,2,3,4,5', 'standup']);
  assert.equal(p('gym every mon wed fri', n).repeat, 'days:1,3,5'); assert.equal(p('gym every mon wed fri', n).due, '2026-12-23');
  assert.equal(p('swim every monday and thursday', n).repeat, 'days:1,4');
  assert.equal(p('clean every weekend', n).repeat, 'days:0,6'); assert.equal(p('clean every weekend', n).due, '2026-12-26');
  assert.equal(p('water plants every monday', n).repeat, 'weekly');
});
