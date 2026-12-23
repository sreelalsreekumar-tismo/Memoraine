// Page history: automatic snapshots, Claude's edits, restore.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create } = require('../electron/mcp-tools.cjs');
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); const id = Number(db.prepare("INSERT INTO pages(title,content,text) VALUES('P','<p>one</p>','one')").run().lastInsertRowid); return { db, id, t: create(db) }; };
const versions = (db, id) => db.prepare('SELECT * FROM page_versions WHERE page_id=? ORDER BY id').all(id);

test('history: the first edit keeps the old text; more edits within 10 minutes do not pile up copies', () => {
  const { db, id } = fresh();
  db.prepare("UPDATE pages SET content='<p>two</p>' WHERE id=?").run(id);
  db.prepare("UPDATE pages SET content='<p>three</p>' WHERE id=?").run(id);
  const v = versions(db, id); assert.equal(v.length, 1); assert.equal(v[0].content, '<p>one</p>'); assert.equal(v[0].source, 'edit');
  db.prepare("UPDATE page_versions SET created_at=datetime('now','-11 minutes') WHERE page_id=?").run(id); // ten minutes later
  db.prepare("UPDATE pages SET content='<p>four</p>' WHERE id=?").run(id);
  assert.deepEqual(versions(db, id).map(x => x.content), ['<p>one</p>', '<p>three</p>']);
});

test('history: a save that changes nothing, or a title-only change, makes no copy; at most 50 are kept; deleting the page removes them', () => {
  const { db, id } = fresh();
  db.prepare("UPDATE pages SET content='<p>one</p>', title='Renamed' WHERE id=?").run(id);
  assert.equal(versions(db, id).length, 0);
  for (let i = 0; i < 60; i++) { db.prepare("UPDATE page_versions SET created_at=datetime('now','-20 minutes') WHERE page_id=?").run(id); db.prepare('UPDATE pages SET content=? WHERE id=?').run(`<p>v${i}</p>`, id); }
  assert.equal(versions(db, id).length, 50); assert.equal(versions(db, id).at(-1).content, '<p>v58</p>');
  db.prepare('DELETE FROM pages WHERE id=?').run(id); assert.equal(versions(db, id).length, 0);
});

test('history: every Claude edit keeps the page as it was first, and can be listed and restored (the restore keeps what it replaced)', () => {
  const { db, id, t } = fresh();
  t.appendToPage(id, 'added');                       // 1
  t.editPageText(id, 'one', 'uno');                  // 2
  t.insertBlocks(id, '0', 'between', { where: 'after' }); // 3
  t.replacePageContent(id, '# New body');            // 4
  const list = t.listPageVersions(id); assert.equal(list.length, 4); assert.ok(list.every(v => v.source === 'claude'));
  const first = list.at(-1); assert.match(db.prepare('SELECT content FROM page_versions WHERE id=?').get(first.id).content, /^<p>one<\/p>$/);
  t.restorePageVersion(id, first.id);
  assert.equal(db.prepare('SELECT content FROM pages WHERE id=?').get(id).content, '<p>one</p>');
  assert.match(db.prepare('SELECT text FROM pages WHERE id=?').get(id).text, /one/);
  assert.equal(t.listPageVersions(id)[0].source, 'before restore'); // the replaced text is itself a version
  assert.throws(() => t.restorePageVersion(id, 99999), /no version/);
  assert.throws(() => t.listPageVersions(424242), /No page/);
});

test('history: restoring a version of a different page is refused, and the toggle / formatting survive the round trip', () => {
  const { db, id, t } = fresh();
  const other = Number(db.prepare("INSERT INTO pages(title,content) VALUES('Q','<p>q</p>')").run().lastInsertRowid);
  t.appendToPage(other, 'x');
  const vid = t.listPageVersions(other)[0].id;
  assert.throws(() => t.restorePageVersion(id, vid), /no version/);
  t.replacePageContent(id, '> Twain\n  - **Made by:** Microsoft');
  const html = db.prepare('SELECT content FROM pages WHERE id=?').get(id).content;
  t.appendToPage(id, 'more'); t.restorePageVersion(id, t.listPageVersions(id).find(v => v.source === 'claude').id);
  assert.equal(db.prepare('SELECT content FROM pages WHERE id=?').get(id).content, html); assert.match(html, /data-toggle/); assert.match(html, /<strong>Made by:<\/strong>/);
});
