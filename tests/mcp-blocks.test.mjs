// Block-level MCP tools: get_page_blocks, insert_blocks, update_block, move_blocks, delete_block.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create } = require('../electron/mcp-tools.cjs');

const fresh = content => {
  const db = new DatabaseSync(':memory:'); migrate(db); const t = create(db);
  const id = Number(db.prepare('INSERT INTO pages(title,content) VALUES(?,?)').run('Test', content).lastInsertRowid);
  return { db, t, id, html: () => db.prepare('SELECT content FROM pages WHERE id=?').get(id).content, text: () => db.prepare('SELECT text FROM pages WHERE id=?').get(id).text };
};
const PAGE = '<h1>Notes</h1><p>Intro</p>'
  + '<div data-toggle="" data-open="false"><p>Twain</p><p>Old line</p></div>'
  + '<p>Below one</p><p>Below two</p>'
  + '<ul><li><p>apple</p></li><li><p>pear</p><ul><li><p>green</p></li></ul></li></ul>';

test('get_page_blocks: ids, types, text and the parent / child structure', () => {
  const { t, id } = fresh(PAGE);
  const { blocks } = t.getPageBlocks(id);
  assert.deepEqual(blocks.map(b => [b.id, b.type, b.text]), [['0', 'heading', 'Notes'], ['1', 'paragraph', 'Intro'], ['2', 'toggle', 'Twain'], ['3', 'paragraph', 'Below one'], ['4', 'paragraph', 'Below two'], ['5', 'list', undefined]]);
  assert.equal(blocks[0].level, 1); assert.equal(blocks[2].open, false);
  assert.deepEqual(blocks[2].children.map(c => [c.id, c.text]), [['2.0', 'Old line']]); // the toggle heading is its own text, not a child
  const list = blocks[5]; assert.equal(list.style, 'bullet');
  assert.deepEqual(list.children.map(c => [c.id, c.type, c.text]), [['5.0', 'list_item', 'apple'], ['5.1', 'list_item', 'pear']]);
  assert.equal(list.children[1].children[0].id, '5.1.0'); assert.equal(list.children[1].children[0].children[0].text, 'green');
  assert.throws(() => t.getPageBlocks(9999), /No page/);
});

test('insert_blocks: Markdown goes inside the "Twain" toggle (and opens it), keeping what was there', () => {
  const { t, id, html } = fresh(PAGE);
  t.insertBlocks(id, '2', '- **Made by:** Microsoft\n- second');
  const h = html();
  assert.match(h, /<div data-toggle="" data-open="true"><p>Twain<\/p><p>Old line<\/p><ul><li><p><strong>Made by:<\/strong> Microsoft<\/p><\/li><li><p>second<\/p><\/li><\/ul><\/div>/);
  assert.ok(!h.includes('**')); // bold, not asterisks
});

test('insert_blocks: inside at the start, before, after, inside a list item, and as html', () => {
  const { t, id, html } = fresh(PAGE);
  t.insertBlocks(id, '2', 'first', { position: 'start' });
  assert.match(html(), /<p>Twain<\/p><p>first<\/p><p>Old line<\/p>/);
  t.insertBlocks(id, '1', 'before intro', { where: 'before' });
  assert.match(html(), /<p>before intro<\/p><p>Intro<\/p>/);
  t.insertBlocks(id, '1', 'after heading', { where: 'before' });
  const ids = t.getPageBlocks(id).blocks;
  const apple = ids.find(b => b.type === 'list').children[0].id;
  t.insertBlocks(id, apple, '- banana', { where: 'after' });
  assert.match(html(), /<li><p>apple<\/p><\/li><li><p>banana<\/p><\/li><li><p>pear/);
  t.insertBlocks(id, apple, '- nested', { where: 'inside' });
  assert.match(html(), /<li><p>apple<\/p><ul><li><p>nested<\/p><\/li><\/ul><\/li>/);
  t.insertBlocks(id, '0', '<p>raw</p>', { where: 'after', format: 'html' });
  assert.match(html(), /<h1>Notes<\/h1><p>raw<\/p>/);
  const apple2 = t.getPageBlocks(id).blocks.find(b => b.type === 'list').children[0].id;
  assert.throws(() => t.insertBlocks(id, apple2, 'plain text', { where: 'after' }), /list items/);
});

test('update_block: changes one block with inline Markdown and leaves everything else alone', () => {
  const { t, id, html } = fresh(PAGE);
  const before = html();
  t.updateBlock(id, '3', 'Now **bold** and `code`');
  assert.equal(html(), before.replace('<p>Below one</p>', '<p>Now <strong>bold</strong> and <code>code</code></p>'));
  t.updateBlock(id, '2', 'Mark Twain');
  assert.match(html(), /<div data-toggle="" data-open="false"><p>Mark Twain<\/p><p>Old line<\/p><\/div>/);
  t.updateBlock(id, '5.0', 'apricot');
  assert.match(html(), /<li><p>apricot<\/p><\/li>/);
  assert.equal(t.getPageBlocks(id).blocks[5].children[1].text, 'pear'); // the other items are untouched
  assert.throws(() => t.updateBlock(id, '5', 'x'), /no text of its own/);
});

test('move_blocks: text below a toggle moves into it, once (no duplicate)', () => {
  const { t, id, html } = fresh(PAGE);
  t.moveBlocks(id, ['3', '4'], '2');
  const h = html();
  assert.match(h, /<div data-toggle="" data-open="true"><p>Twain<\/p><p>Old line<\/p><p>Below one<\/p><p>Below two<\/p><\/div>/);
  assert.equal(h.split('Below one').length - 1, 1); assert.equal(h.split('Below two').length - 1, 1);
  assert.equal(h.match(/<ul><li><p>apple/g).length, 1);
});

test('move_blocks: before / after, start of a toggle, list items between lists, and the refusals', () => {
  const { t, id, html } = fresh(PAGE);
  t.moveBlocks(id, ['4'], '1', { where: 'before' });
  assert.match(html(), /<p>Below two<\/p><p>Intro<\/p>/);
  t.moveBlocks(id, ['4'], '3', { position: 'start' }); // ids shifted: the toggle is now block 3
  assert.match(html(), /<p>Twain<\/p><p>Below one<\/p><p>Old line<\/p>/);
  assert.throws(() => t.moveBlocks(id, ['3'], '3.0'), /into itself/);
  assert.throws(() => t.moveBlocks(id, ['3', '3.0'], '0'), /inside block/);
  assert.throws(() => t.moveBlocks(id, ['1'], '1'), /into itself/);
  assert.throws(() => t.moveBlocks(id, ['1', '1'], '0'), /twice/);
  const list = t.getPageBlocks(id).blocks.find(b => b.type === 'list'), green = list.children[1].children[0].children[0].id;
  t.moveBlocks(id, [green], list.children[0].id, { where: 'after' });
  assert.match(html(), /<li><p>apple<\/p><\/li><li><p>green<\/p><\/li><li><p>pear<\/p><\/li>/);
  assert.ok(!/<ul>\s*<\/ul>/.test(html())); // the emptied nested list is gone
  assert.throws(() => t.moveBlocks(id, [list.children[0].id], '0', { where: 'after' }), /list item/);
});

test('delete_block: removes one block, returns its html to undo, and the last item takes the empty list with it', () => {
  const { t, id, html } = fresh(PAGE);
  const before = html();
  const r = t.deleteBlock(id, '3', 'Below one');
  assert.equal(html(), before.replace('<p>Below one</p>', '')); assert.equal(r.undo_html, '<p>Below one</p>');
  t.insertBlocks(id, '2', r.undo_html, { where: 'after', format: 'html' }); // undo
  assert.equal(html(), before);
  t.deleteBlock(id, '5.1.0.0'); // the only item of the nested list
  assert.match(html(), /<li><p>pear<\/p><\/li>/); assert.ok(!html().includes('green')); assert.ok(!/<ul><\/ul>/.test(html()));
  t.deleteBlock(id, '2.0'); assert.match(html(), /<p>Twain<\/p><\/div>/);
});

test('block tools: an invalid id (or a wrong "expect") gives a clear error and changes nothing', () => {
  const { t, id, html, text } = fresh(PAGE);
  const before = html(), beforeText = text();
  for (const bad of ['99', '2.5', 'abc', '', '1.', '-1', '5.1.0.9']) {
    assert.throws(() => t.updateBlock(id, bad, 'x'), /block id|No block/);
    assert.throws(() => t.deleteBlock(id, bad), /block id|No block/);
    assert.throws(() => t.insertBlocks(id, bad, 'x'), /block id|No block/);
    assert.throws(() => t.moveBlocks(id, [bad], '0'), /block id|No block/);
    assert.throws(() => t.moveBlocks(id, ['1'], bad), /block id|No block/);
  }
  assert.throws(() => t.updateBlock(id, '1', 'x', 'not there'), /does not contain/);
  assert.throws(() => t.deleteBlock(id, '1', 'not there'), /does not contain/);
  assert.throws(() => t.insertBlocks(id, '1', 'x'), /Cannot put blocks inside a paragraph/);
  assert.throws(() => t.insertBlocks(id, '1', '   '), /nothing to insert/);
  assert.throws(() => t.updateBlock(9999, '0', 'x'), /No page/);
  assert.equal(html(), before); assert.equal(text(), beforeText);
});

test('block tools: refuse a page in the Trash, keep the searchable text in step, and are registered with the MCP server', () => {
  const { db, t, id, text } = fresh(PAGE);
  t.updateBlock(id, '1', 'Changed intro'); assert.match(text(), /Changed intro/); assert.ok(!/Intro\b/.test(text().replace('Changed intro', '')));
  db.prepare('UPDATE pages SET trashed=1 WHERE id=?').run(id);
  assert.throws(() => t.deleteBlock(id, '0'), /Trash/);
  const src = readFileSync(new URL('../electron/mcp.cjs', import.meta.url), 'utf8');
  for (const n of ['get_page_blocks', 'insert_blocks', 'update_block', 'move_blocks', 'delete_block']) assert.ok(src.includes(`'${n}'`), n);
});

test('block tools: task lists and tables are described and moved as whole blocks', () => {
  const md = '- [ ] one\n- [x] two\n\n| a | b |\n| --- | --- |\n| 1 | 2 |';
  const { t, id, html } = fresh(require('../electron/markdown.cjs').toHtml(md) + '<div data-toggle="" data-open="true"><p>T</p></div>');
  const b = t.getPageBlocks(id).blocks;
  assert.equal(b[0].style, 'task'); assert.deepEqual(b[0].children.map(c => [c.text, !!c.checked]), [['one', false], ['two', true]]);
  assert.equal(b[1].type, 'table');
  t.moveBlocks(id, ['1'], '2');
  assert.match(html(), /<div data-toggle="" data-open="true"><p>T<\/p><table>/);
  t.insertBlocks(id, '0.0', '- [ ] sub', { where: 'inside' });
  assert.match(html(), /sub/);
  t.updateBlock(id, '0.1', 'second');
  assert.equal(t.getPageBlocks(id).blocks[0].children[1].text, 'second');
});
