import test from 'node:test';
import assert from 'node:assert/strict';
import { freshApp } from './helpers.mjs';

const { api } = await freshApp();
const D = s => new Date(s + 'T00:00:00');
const ev = (start, repeat = '') => ({ id: 1, title: 'e', start, end: null, all_day: 0, color: '#000', reminder: 10, repeat });

test('trash: deleting a page trashes its whole tree (1 for the page, 2 for the rest)', async () => {
  const { api, q, page } = await freshApp();
  const a = page('a'), b = page('b', { parent_id: a }), c = page('c', { parent_id: b }), z = page('z');
  await api.trashPage(a);
  assert.deepEqual(q('SELECT trashed FROM pages ORDER BY id').map(r => r.trashed), [1, 2, 2, 0]);
  assert.ok(c && z);
});
test('trash: restoring brings back the page and what was trashed with it, not subpages deleted earlier', async () => {
  const { api, q, page } = await freshApp();
  const a = page('a'), b = page('b', { parent_id: a }), c = page('c', { parent_id: a });
  await api.trashPage(b); await api.trashPage(a);
  await api.restorePage(a);
  const t = Object.fromEntries(q('SELECT id,trashed FROM pages').map(r => [r.id, r.trashed]));
  assert.equal(t[a], 0); assert.equal(t[c], 0); assert.equal(t[b], 1);
});
test('trash: deleting forever removes the page and all its subpages only', async () => {
  const { api, q, page } = await freshApp();
  const a = page('a'), b = page('b', { parent_id: a }), z = page('z');
  await api.deletePageForever(a);
  assert.deepEqual(q('SELECT id FROM pages').map(r => r.id), [z]); assert.ok(b);
});

test('daily note: opening the same day twice gives the same page', async () => {
  const { api, q } = await freshApp();
  const x = await api.openDailyNote('2026-12-09'), y = await api.openDailyNote('2026-12-09'), z = await api.openDailyNote('2026-12-10');
  assert.equal(x, y); assert.notEqual(x, z);
  assert.equal(q("SELECT COUNT(*) n FROM pages WHERE kind='daily'")[0].n, 2);
});
test('daily note: opened at the same moment from two places still gives one page', async () => {
  const { api, q } = await freshApp();
  const ids = await Promise.all([1, 2, 3, 4].map(() => api.openDailyNote('2026-01-01')));
  assert.equal(new Set(ids).size, 1); assert.equal(q("SELECT COUNT(*) n FROM pages WHERE kind='daily'")[0].n, 1);
});
test('daily note: a blank note is not counted as written, text and images are', async () => {
  const { api, db, q } = await freshApp();
  const a = await api.openDailyNote('2026-02-01'), b = await api.openDailyNote('2026-02-02'), c = await api.openDailyNote('2026-02-03'), d = await api.openDailyNote('2026-02-04');
  db.prepare('UPDATE pages SET text=? WHERE id=?').run('   ', a);
  const blanks = ['\n\n', ' \t\r\n \n']; // what a cleared editor leaves behind
  const extra = await Promise.all(blanks.map((b, i) => api.openDailyNote('2026-03-0' + (i + 1)).then(id => { db.prepare('UPDATE pages SET text=? WHERE id=?').run(b, id); return id; })));
  db.prepare('UPDATE pages SET text=? WHERE id=?').run('hello', b);
  db.prepare('UPDATE pages SET content=? WHERE id=?').run('<p><img src="x"></p>', c);
  const written = q("SELECT day FROM pages WHERE kind='daily' AND trashed=0 AND " + api.WRITTEN + " ORDER BY day").map(r => r.day);
  assert.deepEqual(written, ['2026-02-02', '2026-02-03']); assert.ok(d && extra.length === 2); // blank lines alone do not count
});

test('dates: iso and addDays handle month and year ends', () => {
  assert.equal(api.iso(D('2026-12-31')), '2026-12-31');
  assert.equal(api.iso(api.addDays(D('2026-12-31'), 1)), '2027-01-01');
  assert.equal(api.iso(api.addDays(D('2026-03-01'), -1)), '2026-02-28');
});
test('dates: dayLabel gives a readable weekday and date', () => {
  assert.match(api.dayLabel('2026-12-09'), /Wednesday/); assert.match(api.dayLabel('2026-12-09', false), /Wed/);
});
test('repeat: next date for each kind, keeping the time part', () => {
  assert.equal(api.nextRepeat('2026-01-31', 'daily'), '2026-02-01');
  assert.equal(api.nextRepeat('2026-01-01T09:30', 'weekly'), '2026-01-08T09:30');
  assert.equal(api.nextRepeat('2026-01-15', 'monthly'), '2026-02-15');
  assert.equal(api.nextRepeat('2026-01-15', 'yearly'), '2027-01-15');
  assert.equal(api.nextRepeat('2026-01-15', ''), '2026-01-15');
});
test('events: a single event occurs only on its day', () => {
  assert.ok(api.occurs(ev('2026-12-09T10:00'), D('2026-12-09')));
  assert.ok(!api.occurs(ev('2026-12-09T10:00'), D('2026-12-10')));
});
test('events: repeating events occur on matching days and never before they start', () => {
  assert.ok(api.occurs(ev('2026-12-09T10:00', 'daily'), D('2026-12-15')));
  assert.ok(!api.occurs(ev('2026-12-09T10:00', 'daily'), D('2026-12-08')));
  assert.ok(api.occurs(ev('2026-12-09T10:00', 'weekly'), D('2026-12-16')));
  assert.ok(!api.occurs(ev('2026-12-09T10:00', 'weekly'), D('2026-12-15')));
  assert.ok(api.occurs(ev('2026-12-09T10:00', 'monthly'), D('2027-02-09')));
  assert.ok(api.occurs(ev('2026-12-09T10:00', 'yearly'), D('2028-12-09')));
  assert.ok(!api.occurs(ev('2026-12-09T10:00', 'yearly'), D('2028-12-10')));
});
test('text: graphemes keep emoji sequences whole', () => {
  assert.deepEqual(api.graphemes('a👨‍👩‍👧b'), ['a', '👨‍👩‍👧', 'b']);
});
test('data events: writing tasks or events notifies the app, writing pages does not', async () => {
  const { api, events } = await freshApp();
  await api.db.run("INSERT INTO tasks(title) VALUES('t')"); await api.db.run("INSERT INTO events(title,start) VALUES('e','2026-01-01')");
  assert.equal(events.length, 2);
  await api.db.run("INSERT INTO pages(title) VALUES('p')"); assert.equal(events.length, 2);
});
