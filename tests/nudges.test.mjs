import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
import { planReminders, reminderData, changesReminders } from '../src/mobile/plan.ts';
const require = createRequire(import.meta.url);
const { check, buildBrief } = require('../electron/reminders.cjs'), { create } = require('../electron/mcp-tools.cjs'), { importChanges } = require('../electron/away.cjs');

const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };
const add = (db, title, times, repeat = 'daily', active = 1) => Number(db.prepare("INSERT INTO nudges(title,icon,times,repeat,active) VALUES(?,'🍎',?,?,?)").run(title, times, repeat, active).lastInsertRowid);
const at = (hhmm, day = '2026-12-09') => new Date(`${day}T${hhmm}:00`); // 9 December 2026 is a Wednesday
const titles = r => r.map(x => x.title);

test('a nudge pops up at each of its times, once each, and says what it is', () => {
  const db = fresh(), fired = new Set(); add(db, 'Snacks', '11:00,16:30');
  assert.deepEqual(check(db, at('10:59'), fired), []);
  const r = check(db, at('11:00'), fired); assert.equal(r.length, 1);
  assert.deepEqual([r[0].title, r[0].icon, r[0].sub, r[0].kind], ['Snacks', '🍎', 'Reminder at 11:00', 'nudge']);
  assert.deepEqual(check(db, at('11:01'), fired), []); assert.deepEqual(titles(check(db, at('16:30'), fired)), ['Snacks']); assert.deepEqual(check(db, at('16:31'), fired), []);
  assert.deepEqual(titles(check(db, at('11:00', '2026-12-10'), fired)), ['Snacks'], 'and again the next day');
});
test('a missed nudge is not made up for, only a computer that woke a moment late still shows it', () => {
  const db = fresh(); add(db, 'Water', '11:00');
  assert.equal(check(db, at('11:04'), new Set()).length, 1); assert.equal(check(db, at('11:05'), new Set()).length, 0); assert.equal(check(db, at('15:00'), new Set()).length, 0);
});
test('only on its days, and not while it is switched off', () => {
  const db = fresh(); add(db, 'Weekdays', '11:00', 'days:1,2,3,4,5'); add(db, 'Weekend', '11:00', 'days:0,6'); add(db, 'Off', '11:00', 'daily', 0);
  assert.deepEqual(titles(check(db, at('11:00'), new Set())), ['Weekdays']); assert.deepEqual(titles(check(db, at('11:00', '2026-12-12'), new Set())), ['Weekend']);
});
test('a nudge is no task or event: not in the morning brief, the task list or the agenda', () => {
  const db = fresh(), empty = JSON.stringify(buildBrief(db, at('08:30'))); add(db, 'Snacks', '11:00');
  assert.equal(JSON.stringify(buildBrief(db, at('08:30'))), empty);
  const t = create(db); assert.equal(t.listTasks({}).length, 0); assert.ok(!JSON.stringify(t.getAgenda('2026-12-09')).includes('Snacks'));
});
test('Claude tools: add, list, change, switch off and delete a nudge; wrong values are refused', () => {
  const db = fresh(), t = create(db);
  const { id } = t.addNudge({ title: ' Snacks ', times: ['16:30', '9:00', '16:30'], repeat: 'weekdays', icon: '🍎' });
  assert.deepEqual(t.listNudges(), [{ id, title: 'Snacks', icon: '🍎', times: ['09:00', '16:30'], repeat: 'days:1,2,3,4,5', active: true }]);
  t.updateNudge(id, { active: false }); assert.equal(t.listNudges()[0].active, false); assert.deepEqual(t.listNudges()[0].times, ['09:00', '16:30']);
  t.updateNudge(id, { times: ['10:00'], repeat: 'daily', active: true }); assert.deepEqual([t.listNudges()[0].times, t.listNudges()[0].repeat, t.listNudges()[0].active], [['10:00'], 'daily', true]);
  assert.throws(() => t.addNudge({ title: '', times: ['10:00'] }), /name/); assert.throws(() => t.addNudge({ title: 'x', times: ['25:00'] }), /HH:MM/); assert.throws(() => t.addNudge({ title: 'x', times: [] }), /at least one time/);
  for (const repeat of ['weekly', 'sometimes', '', 'days:']) assert.throws(() => t.addNudge({ title: 'x', times: ['10:00'], repeat }), /repeats daily/);
  assert.throws(() => t.updateNudge(999, {}), /No nudge/); t.deleteNudge(id); assert.deepEqual(t.listNudges(), []); assert.throws(() => t.deleteNudge(id), /No nudge/);
});
test('phone: nudges are planned on their days; events and tasks keep their place when the list is full', () => {
  const now = at('10:00').getTime(), base = { now, taskLead: 10, dayTime: '09:00', occurs: () => false, events: [] };
  const water = { title: 'Water', times: Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00').join(','), repeat: 'daily', icon: '💧' };
  const r = planReminders({ ...base, tasks: [], nudges: [{ title: 'Snacks', times: '09:00,11:00', repeat: 'days:3' }] });
  assert.deepEqual(r.map(x => x.at), [at('11:00').getTime(), at('09:00', '2026-12-16').getTime(), at('11:00', '2026-12-16').getTime()]);
  const late = { id: 1, title: 'Pay rent', due: '2026-12-22', status: 'todo' };
  const full = planReminders({ ...base, tasks: [late], nudges: [water] });
  assert.equal(full.length, 200); assert.ok(full.some(x => x.title === 'Pay rent')); assert.equal(full[0].title, '💧 Water');
  assert.ok(full.every((x, i) => !i || x.at >= full[i - 1].at)); assert.equal(new Set(full.map(x => x.id)).size, 200);
});
test('nudges made while the data folder was away are brought over, without doubles', () => {
  const base = fresh(), local = fresh(), target = fresh();
  for (const db of [base, local, target]) { add(db, 'Lunch', '13:00'); add(db, 'Tea', '16:00'); }
  local.exec("UPDATE nudges SET times='12:30' WHERE title='Lunch'"); local.exec("UPDATE nudges SET times='17:00' WHERE title='Tea'"); target.exec("UPDATE nudges SET times='15:00' WHERE title='Tea'");
  add(local, 'Water', '10:00'); add(local, 'Same', '08:00'); add(target, 'Other', '07:00'); add(target, 'Same', '08:00');
  importChanges(base, local, target, 'laptop');
  assert.deepEqual(target.prepare('SELECT title,times FROM nudges ORDER BY times').all().map(r => r.title + ' ' + r.times), ['Other 07:00', 'Same 08:00', 'Water 10:00', 'Lunch 12:30', 'Tea 15:00', 'Tea (changed on laptop) 17:00']);
});
test('phone: planning again keeps the number of each reminder and never reuses one that already rang', () => {
  const nudges = [{ title: 'Water', times: '10:30,11:00,12:00', repeat: 'daily' }], tasks = [{ id: 1, title: 'Call', due: '2026-12-09T11:10', status: 'todo' }], plan = t => planReminders({ now: at(t).getTime(), taskLead: 10, dayTime: '09:00', occurs: () => false, events: [], tasks, nudges });
  const first = plan('10:00'), later = plan('10:45'), rang = first[0]; assert.equal(first.filter(x => x.at === at('11:00').getTime()).length, 2, 'two in the same minute');
  assert.equal(new Set(first.map(x => x.id)).size, first.length); assert.ok(!later.some(x => x.id === rang.id)); assert.deepEqual(later.slice(0, 3), first.slice(1, 4));
});
test('phone: what is planned comes from the database: no switched-off nudges, and end dates and removed days are included', () => {
  const db = fresh(); add(db, 'On', '10:00'); add(db, 'Off', '10:00', 'daily', 0); db.exec("INSERT INTO events(title,start,repeat,until,skip) VALUES('Gym','2026-12-07T18:00','daily','2026-12-20','2026-12-09')");
  const d = reminderData(db); assert.deepEqual(d.nudges.map(n => n.title), ['On']); assert.deepEqual([d.events[0].until, d.events[0].skip], ['2026-12-20', '2026-12-09']); assert.deepEqual(d.tasks, []);
  assert.deepEqual(['UPDATE nudges SET active=0', 'DELETE FROM events', 'INSERT INTO tasks(title) VALUES(1)', 'UPDATE pages SET title=1'].map(changesReminders), [true, true, true, false]);
});
test('an icon is one emoji, whatever Claude sends', () => { const t = create(fresh()); for (const [icon, want] of [['apple pie', 'a'], ['👨‍👩‍👧 family', '👨‍👩‍👧'], [undefined, '']]) t.addNudge({ title: 'x', times: ['10:00'], icon }) && assert.equal(t.listNudges().at(-1).icon, want); });
