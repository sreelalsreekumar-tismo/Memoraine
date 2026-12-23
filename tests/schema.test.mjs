import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';

const cols = (db, t) => db.prepare(`PRAGMA table_info(${t})`).all().map(c => c.name);

test('a fresh database gets every table and column', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  assert.deepEqual(['kind', 'day', 'section_id'].filter(c => !cols(db, 'pages').includes(c)), []);
  assert.ok(cols(db, 'events').includes('ext'));
  assert.deepEqual(cols(db, 'sections'), ['id', 'name', 'open']);
});

test('migrating is safe to repeat', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  assert.doesNotThrow(() => { migrate(db); migrate(db); });
});

test('an old database (before daily notes and sections) is upgraded and keeps its pages', () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE pages(id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, title TEXT NOT NULL DEFAULT '', icon TEXT DEFAULT '', content TEXT DEFAULT '', text TEXT DEFAULT '', favorite INTEGER DEFAULT 0, trashed INTEGER DEFAULT 0, created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
           INSERT INTO pages(title) VALUES('Old note');`);
  migrate(db);
  const r = db.prepare('SELECT title,kind,day,section_id FROM pages').get();
  assert.equal(r.title, 'Old note'); assert.equal(r.kind, ''); assert.equal(r.day, null); assert.equal(r.section_id, null);
});

test('only one daily note can exist for a day, but ordinary pages are not limited', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.prepare("INSERT INTO pages(title,kind,day) VALUES('a','daily','2026-12-09')").run();
  assert.throws(() => db.prepare("INSERT INTO pages(title,kind,day) VALUES('b','daily','2026-12-09')").run());
  db.prepare("INSERT INTO pages(title,kind,day) VALUES('c','daily','2026-12-10')").run();
  db.prepare("INSERT INTO pages(title) VALUES('x')").run(); db.prepare("INSERT INTO pages(title) VALUES('y')").run();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM pages').get().n, 4);
});

test('subpages of an already-trashed page are moved into the trash on upgrade', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.exec("INSERT INTO pages(id,title,trashed) VALUES(1,'p',1); INSERT INTO pages(id,parent_id,title) VALUES(2,1,'c'); INSERT INTO pages(id,parent_id,title) VALUES(3,2,'g');");
  migrate(db);
  assert.deepEqual(db.prepare('SELECT trashed FROM pages ORDER BY id').all().map(r => r.trashed), [1, 2, 2]);
});

test('migrate removes the page-history table and triggers an older version left behind', () => {
  const db = new DatabaseSync(':memory:'); migrate(db);
  db.exec('CREATE TABLE page_versions(id INTEGER PRIMARY KEY, page_id INTEGER); CREATE TRIGGER pages_history BEFORE UPDATE OF content ON pages BEGIN SELECT 1; END;');
  migrate(db);
  assert.equal(db.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name IN ('page_versions','pages_history')").get().n, 0);
});
