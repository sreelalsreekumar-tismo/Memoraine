import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const df = require('../electron/datafolder.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-df-'));
const open = file => { const db = new DatabaseSync(file); db.__file = file; migrate(db); return db; };

test('default location, then a chosen folder, then back to the default', () => {
  const ud = tmp(), other = tmp();
  let w = df.resolve(ud); assert.deepEqual([w.file, w.shared, w.available], [path.join(ud, 'memoraine.db'), false, true]);
  df.saveChoice(ud, other); w = df.resolve(ud); assert.deepEqual([w.file, w.shared], [path.join(other, 'memoraine.db'), true]);
  df.saveChoice(ud, ud); w = df.resolve(ud); assert.equal(w.shared, false); assert.ok(!fs.existsSync(path.join(ud, 'location.json')), 'choosing the default removes the setting');
  df.saveChoice(ud, path.join(os.tmpdir(), 'gone-' + Date.now())); assert.equal(df.resolve(ud).available, false, 'an unplugged drive is reported, not hidden');
});
test('copyInto puts the whole database in the folder and keeps a backup of what it replaces', () => {
  const ud = tmp(), target = tmp(), backups = path.join(ud, 'backups');
  const a = open(path.join(ud, 'memoraine.db')); a.prepare("INSERT INTO pages(title) VALUES('mine')").run();
  df.copyInto(a, target, backups); a.close();
  const b = new DatabaseSync(path.join(target, 'memoraine.db')); assert.equal(b.prepare('SELECT title FROM pages').get().title, 'mine'); b.prepare("INSERT INTO pages(title) VALUES('theirs')").run(); b.close();
  const c = open(path.join(ud, 'memoraine.db')); df.copyInto(c, target, backups); c.close(); // replace: the folder's copy is saved first
  assert.equal(fs.readdirSync(backups).filter(f => f.startsWith('before-replace')).length, 1);
  assert.ok(df.hasData(target));
});
test('a shared folder uses one file only (no -wal/-shm), the default uses WAL', () => {
  const d = tmp(), f = path.join(d, 'x.db'), db = new DatabaseSync(f);
  df.setJournal(db, true); assert.equal(db.prepare('PRAGMA journal_mode').get().journal_mode, 'delete');
  migrate(db); db.prepare("INSERT INTO pages(title) VALUES('a')").run(); assert.ok(!fs.existsSync(f + '-wal')); db.close();
  const w = new DatabaseSync(path.join(d, 'y.db')); df.setJournal(w, false); assert.equal(w.prepare('PRAGMA journal_mode').get().journal_mode, 'wal'); w.close();
});
test('lock: another device that used the folder a moment ago is reported; the same device, an old lock, or none is not', () => {
  const d = tmp(), now = Date.now();
  assert.equal(df.otherOwner(d, 'laptop', now), null);
  df.touchLock(d, 'desktop', now - 10000); assert.equal(df.otherOwner(d, 'laptop', now).device, 'desktop');
  assert.equal(df.otherOwner(d, 'desktop', now), null);
  assert.equal(df.otherOwner(d, 'laptop', now + df.LOCK_FRESH_MS + 1000), null, 'a lock that stopped updating is stale');
  df.clearLock(d, 'laptop'); assert.ok(fs.existsSync(path.join(d, 'memoraine.lock')), 'only the device that made the lock clears it');
  df.clearLock(d, 'desktop'); assert.ok(!fs.existsSync(path.join(d, 'memoraine.lock')));
});
