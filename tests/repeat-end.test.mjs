import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate, freshApp } from './helpers.mjs';
import { planReminders } from '../src/mobile/plan.ts';
const require = createRequire(import.meta.url);
const { occursToday, check, buildBrief } = require('../electron/reminders.cjs'), { create } = require('../electron/mcp-tools.cjs'), { importChanges } = require('../electron/away.cjs');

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
    [{ repeat: 'daily', until: '2026-12-07' }, ['2026-12-07']],
    [{ repeat: '', until: '2026-12-01', skip: '2026-12-07' }, ['2026-12-07']], // leftovers on an event that does not repeat mean nothing
  ];
  for (const [e, want] of cases) {
    const db = fresh(), ev = { id: 1, title: 'Gym', start: '2026-12-07T18:00', end: null, all_day: 0, reminder: 10, ...e }; add(db, ev);
    const app = [], rem = [], days = []; for (let d = D('2026-12-01'); key(d) <= '2027-01-10'; d.setDate(d.getDate() + 1)) days.push(new Date(d));
    for (const d of days) { if (api.occurs(ev, d)) app.push(key(d)); if (occursToday(ev, d)) rem.push(key(d)); }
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
  assert.deepEqual(target.prepare('SELECT title,until,skip FROM events ORDER BY id').all().map(r => [r.title, r.until, r.skip]), [['Gym', '', '2026-12-09'], ['Both', '2026-12-31', ''], ['Both (changed on laptop)', '', '2026-12-09']]);
});
