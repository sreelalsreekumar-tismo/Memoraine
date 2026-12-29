import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate, freshApp } from './helpers.mjs';
import { planReminders } from '../src/mobile/plan.ts';
const require = createRequire(import.meta.url);
const { check, buildBrief, stillWanted } = require('../electron/reminders.cjs'), repeat = require('../electron/repeat.cjs'), { create } = require('../electron/mcp-tools.cjs'), { importChanges } = require('../electron/away.cjs');

const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };
const add = (db, e) => Number(db.prepare('INSERT INTO events(title,start,reminder,repeat,until,skip) VALUES(?,?,?,?,?,?)').run(e.title ?? 'Gym', e.start, 10, e.repeat ?? '', e.until ?? '', e.skip ?? '').lastInsertRowid);
const D = k => new Date(k + 'T00:00:00'), key = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

test('end date and removed days: the app, the reminders and the Claude tools give the same days', async () => {
  const { api } = await freshApp();
  const cases = [ // [event, first day, last day, expected days]
    [{ repeat: 'daily', until: '2026-12-10' }, ['2026-12-07', '2026-12-08', '2026-12-09', '2026-12-10']],
    [{ repeat: 'daily', until: '2026-12-10', skip: '2026-12-07,2026-12-09' }, ['2026-12-08', '2026-12-10']], // the very first day can go too
    [{ repeat: 'weekly', skip: '2026-12-14' }, ['2026-12-07', '2026-12-21', '2026-12-28', '2027-01-04']],
    [{ repeat: 'days:1,3', until: '2026-12-16', skip: '2026-12-09' }, ['2026-12-07', '2026-12-14', '2026-12-16']],
    [{ repeat: 'monthly', until: '2027-01-06' }, ['2026-12-07']], [{ repeat: 'monthly' }, ['2026-12-07', '2027-01-07']],
    [{ repeat: 'daily', until: '2026-12-07' }, ['2026-12-07']], [{ start: '2026-10-31T18:00', repeat: 'monthly', skip: '2026-11-30' }, ['2026-12-31']], [{ start: '2025-12-20T18:00', repeat: 'yearly', until: '2026-12-19' }, []],
    [{ repeat: '', until: '2026-12-01', skip: '2026-12-07' }, ['2026-12-07']], // leftovers on an event that does not repeat mean nothing
  ];
  for (const [e, want] of cases) {
    const db = fresh(), ev = { id: 1, title: 'Gym', start: '2026-12-07T18:00', end: null, all_day: 0, reminder: 10, ...e }; add(db, ev);
    const app = [], rem = [], days = []; for (let d = D('2026-12-01'); key(d) <= '2027-01-10'; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    for (const d of days) { if (api.occurs(ev, d)) app.push(key(d)); if (repeat.occurs(ev, d)) rem.push(key(d)); }
    const tools = create(db).listEvents('2026-12-01', '2027-01-10').map(x => x.date), name = JSON.stringify(e);
    assert.deepEqual(app, want, 'app ' + name); assert.deepEqual(rem, want, 'reminders ' + name); assert.deepEqual(tools, want, 'tools ' + name);
  }
});
test('no pop-up, no brief line and no phone reminder on a removed day or after the last one', async () => {
  const { api } = await freshApp(), db = fresh(); add(db, { start: '2026-12-07T18:00', repeat: 'daily', until: '2026-12-10', skip: '2026-12-09' });
  const pops = k => check(db, new Date(k + 'T17:50:00'), new Set()).length;
  assert.deepEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map(pops), [1, 0, 1, 0]);
  const brief = k => buildBrief(db, new Date(k + 'T08:30:00')).counts.events; assert.deepEqual(['2026-12-08', '2026-12-09', '2026-12-10', '2026-12-11'].map(brief), [1, 0, 1, 0]);
  const plan = planReminders({ now: D('2026-12-08').getTime(), taskLead: 10, dayTime: '09:00', tasks: [], events: db.prepare('SELECT * FROM events').all(), occurs: api.occurs });
  assert.deepEqual(plan.map(p => key(new Date(p.at))), ['2026-12-08', '2026-12-10']);
});
test('Claude tools: an end date is checked, one day can be removed and put back', () => {
  const db = fresh(), t = create(db), days = () => t.listEvents('2026-12-07', '2026-12-31').map(x => x.date);
  const { id } = t.addEvent({ title: 'Gym', start: '2026-12-07T18:00', repeat: 'daily', until: '2026-12-09' }); assert.deepEqual(days(), ['2026-12-07', '2026-12-08', '2026-12-09']);
  t.skipEventDay(id, '2026-12-08'); assert.deepEqual(days(), ['2026-12-07', '2026-12-09']); assert.deepEqual(t.getEvent(id).removed_days, ['2026-12-08']); assert.equal(t.getEvent(id).until, '2026-12-09');
  assert.throws(() => t.skipEventDay(id, '2026-12-08'), /does not happen/); assert.throws(() => t.skipEventDay(id, '2026-12-10'), /does not happen/); assert.throws(() => t.skipEventDay(id, 'friday'), /YYYY-MM-DD/); assert.throws(() => t.skipEventDay(99, '2026-12-08'), /No event/);
  t.updateEvent(id, { title: 'Gym 2' }); assert.deepEqual(days(), ['2026-12-07', '2026-12-09'], 'another change keeps both');
  t.skipEventDay(id, '2026-12-08', true); assert.equal(days().length, 3); assert.throws(() => t.skipEventDay(id, '2026-12-08', true), /was not removed/);
  t.updateEvent(id, { until: '' }); assert.equal(days().length, 25);
  assert.throws(() => t.updateEvent(id, { until: '2026-12-01' }), /before start/); assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-07', until: '2026-12-09' }), /repeating/); assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-07', repeat: 'daily', until: 'soon' }), /YYYY-MM-DD/);
  t.updateEvent(id, { until: '2026-12-20' }); t.skipEventDay(id, '2026-12-10'); t.updateEvent(id, { repeat: '' });
  assert.deepEqual({ ...db.prepare('SELECT until,skip FROM events WHERE id=?').get(id) }, { until: '', skip: '' }); assert.throws(() => t.skipEventDay(id, '2026-12-07'), /does not repeat/);
  db.exec("INSERT INTO events(id,title,start,repeat,ext) VALUES(50,'G','2026-12-07','daily','ics')"); assert.throws(() => t.skipEventDay(50, '2026-12-08'), /Google/);
});
test('an older database gets the new columns and the nudges table, and keeps its events', async () => {
  const db = new DatabaseSync(':memory:'), { api } = await freshApp();
  db.exec("CREATE TABLE events(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, start TEXT NOT NULL, end TEXT, all_day INTEGER DEFAULT 0, color TEXT DEFAULT '#2383e2', reminder INTEGER DEFAULT 10, repeat TEXT DEFAULT ''); INSERT INTO events(title,start,repeat) VALUES('Gym','2026-12-07T18:00','daily')");
  migrate(db); migrate(db); const e = db.prepare('SELECT * FROM events').get();
  assert.equal(e.title, 'Gym'); assert.equal(e.until, ''); assert.equal(e.skip, ''); assert.equal(api.occurs(e, D('2030-01-01')), true); assert.deepEqual(db.prepare('SELECT * FROM nudges').all(), []);
});
test('a day removed while the data folder was away is brought over', () => {
  const base = fresh(), local = fresh(), target = fresh(); for (const db of [base, local, target]) { add(db, { start: '2026-12-07T18:00', repeat: 'daily' }); add(db, { title: 'Both', start: '2026-12-07T10:00', repeat: 'daily' }); }
  local.exec("UPDATE events SET skip='2026-12-09'"); target.exec("UPDATE events SET until='2026-12-31' WHERE title='Both'");
  importChanges(base, local, target, 'laptop');
  assert.deepEqual(target.prepare('SELECT title,until,skip FROM events ORDER BY id').all().map(r => [r.title, r.until, r.skip]), [['Gym', '', '2026-12-09'], ['Both', '2026-12-31', '2026-12-09']]);
});
test('changed on both sides: different things are joined in one event or nudge, the same thing is kept twice', () => {
  const base = fresh(), local = fresh(), target = fresh();
  for (const db of [base, local, target]) { for (const title of ['Days', 'Fields', 'Clash', 'Moved']) add(db, { title, start: '2026-12-07T18:00', repeat: 'daily', skip: '2026-12-08' }); db.exec("INSERT INTO nudges(title,icon,times) VALUES('Tea','A','16:00'),('Clash','A','09:00')"); }
  local.exec("UPDATE events SET skip='2026-12-25' WHERE title='Days'; UPDATE events SET reminder=60 WHERE title='Fields'; UPDATE events SET reminder=30 WHERE title='Clash'; UPDATE events SET start='2026-12-07T19:00' WHERE title='Moved'; UPDATE nudges SET active=0 WHERE title='Tea'; UPDATE nudges SET times='10:00' WHERE title='Clash'");
  target.exec("UPDATE events SET skip='2026-12-08,2026-12-24' WHERE title='Days'; UPDATE events SET color='#e03e3e' WHERE title='Fields'; UPDATE events SET reminder=15 WHERE title='Clash'; UPDATE events SET end='2026-12-07T18:30' WHERE title='Moved'; UPDATE nudges SET icon='B' WHERE title='Tea'; UPDATE nudges SET times='11:00' WHERE title='Clash'");
  importChanges(base, local, target, 'laptop');
  const one = t => target.prepare('SELECT * FROM events WHERE title=?').all(t);
  assert.deepEqual(one('Days').map(e => e.skip), ['2026-12-24,2026-12-25'], 'both removed days, and the day put back here'); assert.deepEqual(one('Fields').map(e => [e.reminder, e.color]), [[60, '#e03e3e']]);
  assert.deepEqual([one('Clash')[0].reminder, one('Clash (changed on laptop)')[0].reminder], [15, 30]); assert.equal(one('Moved (changed on laptop)').length, 1, 'start and end belong together'); assert.equal(target.prepare('SELECT COUNT(*) n FROM events').get().n, 6);
  assert.deepEqual(target.prepare('SELECT title,icon,times,active FROM nudges ORDER BY id').all().map(n => Object.values(n).join(' ')), ['Tea B 16:00 0', 'Clash A 11:00 1', 'Clash (changed on laptop) A 10:00 1']);
});
test('an event of several days: Claude and the brief see it on every day, the pop-up comes on the first', () => {
  const db = fresh(), t = create(db); t.addEvent({ title: 'Fair', start: '2026-12-28T10:00', end: '2026-12-30T17:00' });
  for (const k of ['2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31']) { const on = k > '2026-12-27' && k < '2026-12-31' ? 1 : 0; assert.equal(t.listEvents(k, k).length, on, k); assert.equal(buildBrief(db, new Date(k + 'T08:00:00')).counts.events, on, k); assert.equal(check(db, new Date(k + 'T09:55:00'), new Set()).length, k === '2026-12-28' ? 1 : 0, k); }
  assert.doesNotMatch(buildBrief(db, new Date('2026-12-29T08:00:00')).sub, /first at/); assert.deepEqual(t.listEvents('2026-12-28', '2026-12-29').map(e => e.time), ['10:00', 'ongoing']);
  const plan = planReminders({ now: D('2026-12-27').getTime(), taskLead: 10, dayTime: '09:00', tasks: [], events: db.prepare('SELECT * FROM events').all(), occurs: repeat.occurs }); assert.deepEqual(plan.map(p => key(new Date(p.at))), ['2026-12-28'], 'the phone too');
});
test('Claude tools never leave an event without a day, and moving the start keeps the length', () => {
  const db = fresh(), t = create(db), { id } = t.addEvent({ title: 'Gym', start: '2026-12-07T18:00', end: '2026-12-07T19:00', repeat: 'daily', until: '2026-12-08' });
  t.skipEventDay(id, '2026-12-07'); assert.throws(() => t.skipEventDay(id, '2026-12-08'), /only day left/); assert.throws(() => t.updateEvent(id, { until: '2026-12-07' }), /No day would be left/); assert.equal(t.listEvents('2026-12-01', '2026-12-31').length, 1);
  assert.equal(t.searchEvents('Gym')[0].until, '2026-12-08'); assert.throws(() => t.updateEvent(id, { start: '2026-12-20T18:00' }), /until is before start/);
  t.updateEvent(id, { start: '2026-12-01T09:30' }); assert.equal(t.getEvent(id).end, '2026-12-01T10:30'); t.updateEvent(id, { start: '2026-12-03T09:30' }); assert.equal(t.getEvent(id).end, '2026-12-03T10:30');
});
test('a snoozed reminder stays quiet once the nudge is off, the task is done, or either is deleted', () => {
  { const db = fresh(); db.exec("INSERT INTO tasks(title,due) VALUES('Call','2026-12-07T10:00')"); const x = check(db, new Date('2026-12-07T10:00:00'), new Set())[0]; assert.equal(stillWanted(db, x), true); db.exec("UPDATE tasks SET status='done'"); assert.equal(stillWanted(db, x), false); }
  const db = fresh(); db.exec("INSERT INTO nudges(title,times) VALUES('Tea','10:00')"); const x = check(db, new Date('2026-12-07T10:00:00'), new Set())[0];
  assert.equal(stillWanted(db, x), true); db.exec('UPDATE nudges SET active=0'); assert.equal(stillWanted(db, x), false); db.exec('DELETE FROM nudges'); assert.equal(stillWanted(db, x), false); assert.equal(stillWanted(db, { title: 'an event' }), true);
});
test('hasDays: false only when the end date and removed days leave nothing', async () => {
  const { api } = await freshApp(), ev = o => ({ id: 1, title: 'Gym', start: '2026-12-07T18:00', end: null, all_day: 0, reminder: 10, color: '', repeat: 'weekly', until: '', skip: '', ...o });
  const cases = [[{}, true], [{ until: '2026-12-08' }, true], [{ until: '2026-12-08', skip: '2026-12-07' }, false], [{ until: '2026-12-14', skip: '2026-12-07' }, true], [{ skip: '2026-12-07' }, true], [{ repeat: '', until: '2026-12-01', skip: '2026-12-07' }, true]];
  for (const [o, want] of cases) { assert.equal(api.hasDays(ev(o)), want, JSON.stringify(o)); assert.equal(repeat.hasDays(ev(o)), want, 'main process ' + JSON.stringify(o)); }
  const t0 = Date.now(), odd = ev({ repeat: 'days:', until: '9999-12-31', skip: '2026-12-07' }); assert.equal(api.hasDays(odd), false); assert.equal(repeat.hasDays(odd), false); assert.ok(Date.now() - t0 < 1000, 'and it never keeps searching');
});
test('standard events and Google events share the theme colour; a colour you picked stays', async () => {
  const { api } = await freshApp();
  assert.deepEqual([{ color: '#2383e2' }, { color: '' }, { color: '#e03e3e', ext: 'ics' }, { color: '#e03e3e' }].map(api.eventColor), ['var(--event)', 'var(--event)', 'var(--event)', '#e03e3e']);
});
test('changes that together would leave an event without a day arrive as a separate copy', () => {
  const base = fresh(), local = fresh(), target = fresh(); for (const db of [base, local, target]) add(db, { start: '2026-12-07T18:00', repeat: 'daily', until: '2026-12-08' });
  local.exec("UPDATE events SET skip='2026-12-07'"); target.exec("UPDATE events SET skip='2026-12-08'"); importChanges(base, local, target, 'laptop');
  const all = target.prepare('SELECT * FROM events').all(); assert.equal(all.length, 2); assert.ok(all.every(repeat.hasDays));
});
