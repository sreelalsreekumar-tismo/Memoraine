import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const { buildBrief, briefDue, splitSnoozed, snoozeAt, BRIEF_TIMES } = createRequire(import.meta.url)('../electron/reminders.cjs');
const today = '2026-12-09'; // a Wednesday
const at = hhmm => new Date(`${today}T${hhmm}:00`);
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };

test('morning brief: counts events, tasks due today and overdue tasks, and names the next event', () => {
  const db = fresh();
  db.prepare("INSERT INTO events(title,start) VALUES('Standup','2026-12-09T09:30'),('Review','2026-12-09T15:00'),('Other day','2026-12-10T09:00')").run();
  db.prepare("INSERT INTO tasks(title,due) VALUES('a','2026-12-09'),('b','2026-12-09T17:00'),('late','2026-12-01'),('done one','2026-12-09')").run();
  db.prepare("UPDATE tasks SET status='done' WHERE title='done one'").run();
  const b = buildBrief(db, at('08:30'));
  assert.equal(b.title, 'Good morning'); assert.equal(b.sub, '2 events · 2 tasks due · 1 overdue · first at 09:30'); assert.deepEqual(b.counts, { events: 2, due: 2, late: 1 });
  assert.equal(buildBrief(db, at('13:00')).title, 'Good afternoon'); assert.equal(buildBrief(db, at('13:00')).sub.endsWith('first at 15:00'), true);
});

test('morning brief: a repeating event counts, a day with nothing says so, singular wording', () => {
  const db = fresh();
  assert.equal(buildBrief(db, at('08:30')).sub, 'Nothing scheduled today. Enjoy the open time');
  db.prepare("INSERT INTO events(title,start,repeat,all_day) VALUES('Daily sync','2026-12-01T10:00','daily',0),('Birthday','2026-12-09',  '',1)").run();
  db.prepare("INSERT INTO tasks(title,due) VALUES('one','2026-12-09')").run();
  assert.equal(buildBrief(db, at('08:30')).sub, '2 events · 1 task due · first at 10:00');
});

test('morning brief: shows once a day from the chosen time, only when switched on', () => {
  const s = { dailyBrief: true, briefTime: '08:30', lastBrief: '' };
  assert.equal(briefDue(s, at('08:29')), false); assert.equal(briefDue(s, at('08:30')), true); assert.equal(briefDue(s, at('15:00')), true);
  assert.equal(briefDue({ ...s, lastBrief: today }, at('09:00')), false); assert.equal(briefDue({ ...s, lastBrief: '2026-12-08' }, at('09:00')), true);
  assert.equal(briefDue({ ...s, dailyBrief: false }, at('09:00')), false); assert.equal(briefDue({ ...s, briefTime: '03:00' }, at('09:00')), false); // only the offered times
  assert.ok(BRIEF_TIMES.includes('08:30'));
});

test('snooze: minutes or tomorrow morning, due ones are split from waiting ones', () => {
  const now = at('14:00');
  assert.equal(snoozeAt('10', now), now.getTime() + 10 * 60000); assert.equal(snoozeAt('30', now), now.getTime() + 30 * 60000);
  assert.equal(snoozeAt('999', now), now.getTime() + 10 * 60000); // only the offered lengths
  assert.equal(new Date(snoozeAt('tomorrow', now)).toISOString(), new Date('2026-12-10T09:00:00').toISOString());
  assert.equal(new Date(snoozeAt('tomorrow', now, '07:00')).getHours(), 7);
  const { due, rest } = splitSnoozed([{ at: 5, t: 'a' }, { at: 20, t: 'b' }, { at: 10, t: 'c' }], 10);
  assert.deepEqual(due.map(x => x.t), ['a', 'c']); assert.deepEqual(rest.map(x => x.t), ['b']);
});

test('wiring: reminders pop-ups carry Snooze buttons, the toast page sends the choice, settings are validated', () => {
  const main = readFileSync('electron/main.cjs', 'utf8'), toast = readFileSync('electron/toast.html', 'utf8'), pre = readFileSync('electron/toast-preload.cjs', 'utf8');
  assert.match(main, /showToast\(\{ \.\.\.t, snooze: true \}\)/); assert.match(main, /toast:snooze/); assert.match(main, /BRIEF_TIMES\.includes\(patch\.briefTime\)/);
  assert.match(toast, /data-m="10"/); assert.match(toast, /data-m="tomorrow"/); assert.match(pre, /toast:snooze/);
});
