import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { freshApp, migrate } from './helpers.mjs';
const { purgeTrash } = createRequire(import.meta.url)('../electron/schema.cjs');

const ago = days => `datetime('now','-${days} days')`;
const add = (db, title, { parent = null, trashed = 0, at = null } = {}) =>
  Number(db.prepare(`INSERT INTO pages(title,parent_id,trashed,trashed_at) VALUES(?,?,?,${at ? ago(at) : 'NULL'})`).run(title, parent, trashed).lastInsertRowid);
const titles = db => db.prepare('SELECT title FROM pages ORDER BY id').all().map(r => r.title);

test('upgrade: pages already in the Trash start their 30 days at the upgrade, not at once', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  const id = add(db, 'old trash', { trashed: 1 }); // no date recorded yet
  migrate(db);
  assert.ok(db.prepare('SELECT trashed_at FROM pages WHERE id=?').get(id).trashed_at);
  assert.equal(purgeTrash(db), 0); assert.deepEqual(titles(db), ['old trash']);
});

test('purge removes pages trashed more than 30 days ago, together with their subpages', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  const old = add(db, 'old', { trashed: 1, at: 31 }), sub = add(db, 'old sub', { parent: old, trashed: 2, at: 31 });
  add(db, 'old subsub', { parent: sub, trashed: 2, at: 31 });
  assert.equal(purgeTrash(db), 3); assert.deepEqual(titles(db), []);
});

test('purge keeps recent trash, live pages and daily notes', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  add(db, 'recent', { trashed: 1, at: 29 }); add(db, 'live'); add(db, 'live but old');
  db.prepare("INSERT INTO pages(title,kind,day) VALUES('d','daily','2020-01-01')").run();
  assert.equal(purgeTrash(db), 0); assert.equal(titles(db).length, 4);
});

test('purge never touches a live subpage of an expired page, and is exact at the boundary', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  const old = add(db, 'old', { trashed: 1, at: 40 });
  add(db, 'live child', { parent: old, trashed: 0 });
  add(db, 'edge', { trashed: 1, at: 30 });
  purgeTrash(db);
  assert.deepEqual(titles(db), ['live child']);
});

test('a custom number of days is honoured', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  add(db, 'a', { trashed: 1, at: 8 }); add(db, 'b', { trashed: 1, at: 6 });
  assert.equal(purgeTrash(db, 7), 1); assert.deepEqual(titles(db), ['b']);
});

test('trashing stamps the date on the page and its subpages; restoring clears it', async () => {
  const { api, q, page } = await freshApp();
  const a = page('a'), b = page('b', { parent_id: a });
  await api.trashPage(a);
  assert.ok(q('SELECT trashed_at FROM pages WHERE id=?', [a])[0].trashed_at); assert.ok(q('SELECT trashed_at FROM pages WHERE id=?', [b])[0].trashed_at);
  await api.restorePage(a);
  assert.deepEqual(q('SELECT trashed_at FROM pages').map(r => r.trashed_at), [null, null]);
});

test('Empty Trash removes everything in the Trash and nothing else', async () => {
  const { api, q, page } = await freshApp();
  const a = page('a'), sub = page('sub', { parent_id: a }), keep = page('keep'), alone = page('alone');
  await api.trashPage(a); await api.trashPage(alone);
  await api.openDailyNote('2026-01-01');
  await api.emptyTrash();
  assert.deepEqual(q('SELECT id FROM pages WHERE COALESCE(kind,\'\')=\'\'').map(r => r.id), [keep]); assert.ok(sub);
  assert.equal(q("SELECT COUNT(*) n FROM pages WHERE kind='daily'")[0].n, 1);
});

test('days left counts down from 30 and never goes below zero', async () => {
  const { api } = await freshApp();
  const now = Date.parse('2026-12-31T12:00:00Z'), stamp = d => new Date(now - d * 864e5).toISOString().slice(0, 19).replace('T', ' ');
  assert.equal(api.daysLeft(stamp(0), now), 30); assert.equal(api.daysLeft(stamp(1), now), 29); assert.equal(api.daysLeft(stamp(29), now), 1);
  assert.equal(api.daysLeft(stamp(30), now), 0); assert.equal(api.daysLeft(stamp(90), now), 0);
  assert.equal(api.daysLeft(null, now), 30);
});
