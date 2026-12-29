import test from 'node:test';
import assert from 'node:assert/strict';
import { planReminders } from '../src/mobile/plan.ts';

const at = (y, m, d, h = 0, mi = 0) => new Date(y, m - 1, d, h, mi).getTime();
const same = (e, d) => e.start.slice(0, 10) === `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const base = { now: at(2026, 12, 23, 10), taskLead: 10, dayTime: '09:00', occurs: same };

test('planReminders: timed events, all-day events, timed and date-only tasks; past and far-future ones are left out', () => {
  const r = planReminders({ ...base,
    events: [{ id: 1, title: 'Dentist', start: '2026-12-24T15:00', end: null, all_day: 0, reminder: 30, repeat: '' }, { id: 2, title: 'Holiday', start: '2026-12-25', end: null, all_day: 1, reminder: 10, repeat: '' }, { id: 3, title: 'Old', start: '2026-12-23T08:00', end: null, all_day: 0, reminder: 10, repeat: '' }, { id: 4, title: 'Silent', start: '2026-12-24T09:00', end: null, all_day: 0, reminder: -1, repeat: '' }],
    tasks: [{ id: 1, title: 'Call Ravi', due: '2026-12-23T17:00', status: 'todo' }, { id: 2, title: 'Pay rent', due: '2026-12-26', status: 'todo' }, { id: 3, title: 'Done', due: '2026-12-24', status: 'done' }, { id: 4, title: 'Far', due: '2027-03-01', status: 'todo' }] });
  assert.deepEqual(r.map(x => x.title), ['Call Ravi', 'Dentist', 'Holiday', 'Pay rent']);
  assert.deepEqual(r.map(x => x.at), [at(2026, 12, 23, 16, 50), at(2026, 12, 24, 14, 30), at(2026, 12, 25, 9), at(2026, 12, 26, 9)]);
  assert.equal(new Set(r.map(x => x.id)).size, 4); assert.ok(r.every(x => Number.isInteger(x.id) && x.id > 0 && x.id < 2 ** 31), 'numbers Android accepts'); assert.match(r[1].body, /Starts at 15:00/);
});
test('planReminders: repeating events use the occurs rule for each day, and the list is capped', () => {
  const daily = { id: 1, title: 'Standup', start: '2026-12-01T09:30', end: null, all_day: 0, reminder: 5, repeat: 'daily' };
  const r = planReminders({ ...base, events: [daily], tasks: [], occurs: () => true, max: 5 });
  assert.equal(r.length, 5); assert.equal(r[0].at, at(2026, 12, 24, 9, 25));
});

test('planReminders: a task added after its early warning rings at its time, not never', () => {
  const now = new Date(2026, 11, 9, 14, 25).getTime(), utc = ms => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');
  const at = made => planReminders({ tasks: [{ id: 1, title: 'Call', due: '2026-12-09T14:30', status: 'todo', created_at: utc(made) }], events: [], now, taskLead: 10, dayTime: '09:00', occurs: () => false }).map(r => new Date(r.at).toTimeString().slice(0, 5));
  assert.deepEqual(at(now - 1000), ['14:30']); // the warning would have been at 14:20
  assert.deepEqual(at(now - 3600000), []); // added in time, and it already rang
});
