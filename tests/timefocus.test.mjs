import test from 'node:test';
import assert from 'node:assert/strict';
import { timeBlock, clock, spentLabel } from '../src/timeblock.ts';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';

test('timeBlock: uses the task time or 9:00, adds the duration, stays inside the day', () => {
  assert.deepEqual(timeBlock('2026-03-05T14:30', 45), { start: '2026-03-05T14:30', end: '2026-03-05T15:15' });
  assert.deepEqual(timeBlock('2026-03-05', 60), { start: '2026-03-05T09:00', end: '2026-03-05T10:00' });
  assert.equal(timeBlock('2026-03-05T23:30', 120).end, '2026-03-05T23:59');
  assert.equal(timeBlock(null, 60), null); assert.equal(timeBlock('', 60), null);
});
test('clock and spentLabel', () => {
  assert.equal(clock(1500), '25:00'); assert.equal(clock(59.2), '1:00'); assert.equal(clock(-3), '0:00');
  assert.equal(spentLabel(40), '40m'); assert.equal(spentLabel(95), '1h 35m'); assert.equal(spentLabel(120), '2h');
});
test('tasks have a spent column that defaults to 0 and can be added to', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); migrate(db);
  const id = Number(db.prepare("INSERT INTO tasks(title) VALUES('x')").run().lastInsertRowid);
  assert.equal(db.prepare('SELECT spent FROM tasks WHERE id=?').get(id).spent, 0);
  db.prepare('UPDATE tasks SET spent=COALESCE(spent,0)+? WHERE id=?').run(25, id);
  assert.equal(db.prepare('SELECT spent FROM tasks WHERE id=?').get(id).spent, 25);
});
