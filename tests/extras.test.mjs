import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
import { normTag, parseTags, joinTags, tagLike } from '../src/tags.ts';
import { STARTERS } from '../src/templates.ts';
const require = createRequire(import.meta.url);
const cjs = require('../electron/tags.cjs');
const { create } = require('../electron/mcp-tools.cjs');
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return { db, t: create(db) }; };

test('tags: normalised the same way in the app and in the MCP server', () => {
  for (const s of ['Project', '#Work', '  two words ', 'a,b', 'UPPER', '##x', 'x'.repeat(40), '---', '', 'Ünï']) assert.equal(normTag(s), cjs.normTag(s), JSON.stringify(s));
  assert.equal(normTag('#Two Words'), 'two-words'); assert.equal(normTag('x'.repeat(40)).length, 30);
  for (const list of [['a', 'B', 'a', '#c'], [], ['  ', ''], Array.from({ length: 20 }, (_, i) => 't' + i)]) assert.equal(joinTags(list), cjs.joinTags(list));
  assert.equal(joinTags(['b', 'a', 'B']), ',b,a,'); assert.deepEqual(parseTags(',b,a,'), ['b', 'a']); assert.equal(parseTags(joinTags(Array.from({ length: 20 }, (_, i) => 't' + i))).length, 12);
  assert.equal(tagLike('100%_x'), '%,100\\%\\_x,%'); assert.equal(tagLike('x'), cjs.tagLike('x'));
});

test('tags: Claude can set them, read them back and find pages by #tag; a tag is matched whole', () => {
  const { db, t } = fresh();
  const a = t.createPage({ title: 'A' }).id, b = t.createPage({ title: 'B' }).id;
  t.updatePage(a, { tags: ['Work', '#project'] }); t.updatePage(b, { tags: ['workshop'] });
  assert.deepEqual(t.getPage(a).tags, ['work', 'project']);
  assert.deepEqual(t.searchPages('#work').map(p => p.id), [a]); // not "workshop"
  assert.deepEqual(t.searchPages('#project')[0].tags, ['work', 'project']);
  assert.deepEqual(t.searchPages('#nothing'), []);
  t.updatePage(a, { tags: [] }); assert.deepEqual(t.getPage(a).tags, []); assert.deepEqual(t.searchPages('#work'), []);
  assert.throws(() => t.updatePage(a, { tags: 'work' }), /list of words/);
  assert.equal(db.prepare('SELECT tags FROM pages WHERE id=?').get(a).tags, '');
});

test('templates: the table exists, covers and tags are columns, and the starters are real pages', () => {
  const { db } = fresh();
  db.prepare("INSERT INTO templates(name,icon,content) VALUES('Mine','📋','<p>x</p>')").run();
  assert.equal(db.prepare('SELECT COUNT(*) n FROM templates').get().n, 1);
  const cols = db.prepare('PRAGMA table_info(pages)').all().map(c => c.name); assert.ok(cols.includes('cover') && cols.includes('tags'));
  assert.deepEqual(STARTERS.map(s => s.name), ['Weekly review', 'Project plan', 'Bug report']);
  for (const s of STARTERS) { assert.ok(s.builtIn && s.content.startsWith('<h2>')); assert.ok((s.content.match(/<ul data-type="taskList">/g) || []).length >= 1); }
  migrate(db); migrate(db); // running the migration again changes nothing
});
