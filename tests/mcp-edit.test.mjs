// The Memoraine MCP edit tools and the Markdown converter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create, stripTags } = require('../electron/mcp-tools.cjs');
const { toHtml, inline } = require('../electron/markdown.cjs');
const edit = require('../electron/html-edit.cjs');
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return { db, t: create(db) }; };
const html = (db, id) => db.prepare('SELECT content FROM pages WHERE id=?').get(id).content;

// ---- Markdown ----
test('Markdown: bold, italic, strike, highlight, code and links become real formatting', () => {
  assert.equal(inline('**Made by:** TWAIN'), '<strong>Made by:</strong> TWAIN');
  assert.equal(inline('a *b* and _c_ and ~~d~~ and ==e=='), 'a <em>b</em> and <em>c</em> and <s>d</s> and <mark>e</mark>');
  assert.equal(inline('use `a<b>` here'), 'use <code>a&lt;b&gt;</code> here');
  assert.equal(inline('[Memoraine](https://example.com?a=1&b=2)'), '<a href="https://example.com?a=1&amp;b=2">Memoraine</a>');
});
test('Markdown: a link that is not http, https or mailto is not turned into a link (no javascript: links)', () => {
  assert.equal(inline('[click](javascript:alert(1))'), 'click');
  assert.equal(inline('snake_case_name and 2*3*4'), 'snake_case_name and 2*3*4'); // not italic
});
test('Markdown: nothing typed can inject HTML', () => {
  assert.equal(toHtml('<script>alert(1)</script> **x**'), '<p>&lt;script&gt;alert(1)&lt;/script&gt; <strong>x</strong></p>');
  assert.equal(toHtml('<img src=x onerror=1>'), '<p>&lt;img src=x onerror=1&gt;</p>');
});
test('Markdown: headings, bullets, numbered lists and nesting', () => {
  assert.equal(toHtml('# One\n## Two\n###### Six'), '<h1>One</h1><h2>Two</h2><h6>Six</h6>');
  assert.equal(toHtml('1. A scanner\n2. A driver\n3. A program'), '<ol><li><p>A scanner</p></li><li><p>A driver</p></li><li><p>A program</p></li></ol>');
  assert.equal(toHtml('- a\n  - b\n    - c\n- d'), '<ul><li><p>a</p><ul><li><p>b</p><ul><li><p>c</p></li></ul></li></ul></li><li><p>d</p></li></ul>');
  assert.equal(toHtml('3. three\n4. four'), '<ol start="3"><li><p>three</p></li><li><p>four</p></li></ol>');
  assert.equal(toHtml('- **Made by:** TWAIN'), '<ul><li><p><strong>Made by:</strong> TWAIN</p></li></ul>');
});
test('Markdown: task lists, tables, code blocks and rules', () => {
  assert.match(toHtml('- [x] done\n- [ ] todo'), /^<ul data-type="taskList"><li data-checked="true" data-type="taskItem">.*<p>done<\/p>.*<li data-checked="false"/);
  assert.equal(toHtml('| a | b |\n|---|---|\n| 1 | 2 |'), '<table><tbody><tr><th><p>a</p></th><th><p>b</p></th></tr><tr><td><p>1</p></td><td><p>2</p></td></tr></tbody></table>');
  assert.equal(toHtml('```\nlet x = 1 < 2;\n  # not a heading\n```'), '<pre><code>let x = 1 &lt; 2;\n  # not a heading</code></pre>');
  assert.equal(toHtml('a\n---\nb'), '<p>a</p><hr><p>b</p>');
});
test('Markdown: a "> " line is a toggle, and the lines indented under it are inside it', () => {
  assert.equal(toHtml('> What is TWAIN?\n  A standard.\n  - a\n  - b\nOutside'), '<div data-toggle="" data-open="true"><p>What is TWAIN?</p><p>A standard.</p><ul><li><p>a</p></li><li><p>b</p></li></ul></div><p>Outside</p>');
  assert.equal(toHtml('> Empty one'), '<div data-toggle="" data-open="true"><p>Empty one</p></div>');
  assert.equal(toHtml('> A\n  x\n\n  y\n> B'), '<div data-toggle="" data-open="true"><p>A</p><p>x</p><p>y</p></div><div data-toggle="" data-open="true"><p>B</p></div>');
});
test('Markdown: windows line endings, blank input and plain text behave', () => {
  assert.equal(toHtml('a\r\nb'), '<p>a</p><p>b</p>'); assert.equal(toHtml(''), ''); assert.equal(toHtml('   \n  '), '');
});

// ---- HTML edit helpers ----
test('insertIntoToggle puts text inside the matching toggle (even nested), opens it, and leaves the rest alone', () => {
  const page = '<h2>Intro</h2><div data-toggle="" data-open="false"><p>Twain</p></div><div data-toggle="" data-open="true"><p>Outer</p><div data-toggle="" data-open="true"><p>Inner</p><p>x</p></div></div><p>End</p>';
  assert.equal(edit.insertIntoToggle(page, 'Twain', '<p>NEW</p>'), '<h2>Intro</h2><div data-toggle="" data-open="true"><p>Twain</p><p>NEW</p></div><div data-toggle="" data-open="true"><p>Outer</p><div data-toggle="" data-open="true"><p>Inner</p><p>x</p></div></div><p>End</p>');
  assert.match(edit.insertIntoToggle(page, 'inner', '<p>NEW</p>'), /<p>Inner<\/p><p>x<\/p><p>NEW<\/p><\/div><\/div><p>End/);
  assert.throws(() => edit.insertIntoToggle(page, 'Missing', '<p>x</p>'), /No toggle/);
});
test('insertAfterBlock finds a top-level block by its text, preferring an exact match', () => {
  const page = '<h2>TWAIN vs WIA</h2><p>about TWAIN</p><h2>TWAIN</h2><p>end</p>';
  assert.equal(edit.insertAfterBlock(page, 'TWAIN', '<p>X</p>'), '<h2>TWAIN vs WIA</h2><p>about TWAIN</p><h2>TWAIN</h2><p>X</p><p>end</p>');
  assert.throws(() => edit.insertAfterBlock(page, 'nope', '<p>X</p>'), /No block/);
});
test('replaceText changes words only, never tags or attributes, and handles & < >', () => {
  const r = edit.replaceText('<p class="note">note &amp; note</p><a href="/note">note</a>', 'note', 'memo', true);
  assert.equal(r.html, '<p class="note">memo &amp; memo</p><a href="/note">memo</a>'); assert.equal(r.count, 3);
  assert.equal(edit.replaceText('<p>a &amp; b</p>', 'a & b', 'x < y').html, '<p>x &lt; y</p>');
  assert.equal(edit.replaceText('<p>aaa</p>', 'a', 'b').count, 1);
  assert.throws(() => edit.replaceText('<p>x</p>', '', 'y'), /empty/);
});

// ---- tools ----
test('insert_into_page: Claude can put the pasted-at-the-end text inside the toggle it belongs in', () => {
  const { t, db } = fresh();
  const { id } = t.createPage({ title: 'Project', content: '## Requirements\n> Twain\n## Other' });
  assert.equal(edit.toggles(html(db, id)).length, 1);
  t.insertIntoPage(id, '## What is TWAIN?\nA standard.\n\n- **Made by:** group\n- **Platforms:** Windows', { toggle: 'Twain' });
  const h = html(db, id), tg = edit.toggles(h)[0];
  assert.match(h.slice(tg.start, tg.after), /What is TWAIN\?<\/h2><p>A standard\.<\/p><ul><li><p><strong>Made by:<\/strong> group/);
  assert.ok(h.indexOf('<h2>Other</h2>') >= tg.after, 'the section after the toggle stays after it');
  assert.match(t.getPage(id).text, /What is TWAIN\?/);
});
test('insert_into_page: start, end and after a heading all keep existing content', () => {
  const { t, db } = fresh(); const { id } = t.createPage({ title: 'P', content: '# A\nbody a\n# B\nbody b' });
  t.insertIntoPage(id, 'FIRST', { position: 'start' }); t.insertIntoPage(id, 'LAST'); t.insertIntoPage(id, 'MID', { after: 'A' });
  assert.equal(html(db, id), '<p>FIRST</p><h1>A</h1><p>MID</p><p>body a</p><h1>B</h1><p>body b</p><p>LAST</p>');
  assert.throws(() => t.insertIntoPage(id, 'x', { position: 'middle' }), /start or end/);
  assert.throws(() => t.insertIntoPage(999, 'x'), /No page/);
});
test('edit_page_text fixes a typo in place and keeps formatting; a missing phrase is an error', () => {
  const { t, db } = fresh(); const { id } = t.createPage({ title: 'P', content: '# Richo\n**Richo** fi70f' });
  assert.deepEqual(t.editPageText(id, 'Richo', 'Ricoh', true), { id, replaced: 2 });
  assert.equal(html(db, id), '<h1>Ricoh</h1><p><strong>Ricoh</strong> fi70f</p>');
  assert.match(db.prepare('SELECT text FROM pages WHERE id=?').get(id).text, /Ricoh/);
  assert.throws(() => t.editPageText(id, 'zzz', 'y'), /not found/);
});
test('replace_page_content swaps the body (Markdown or HTML) and refreshes the searchable text', () => {
  const { t, db } = fresh(); const { id } = t.createPage({ title: 'P', content: 'old words' });
  t.replacePageContent(id, '# New\n- **x**'); assert.equal(html(db, id), '<h1>New</h1><ul><li><p><strong>x</strong></p></li></ul>');
  assert.equal(t.searchPages('old').length, 0); assert.equal(t.searchPages('New').length, 1);
  t.replacePageContent(id, '<p>raw</p>', 'html'); assert.equal(html(db, id), '<p>raw</p>');
  assert.throws(() => t.replacePageContent(id, 'x', 'pdf'), /format/);
});
test('get_page_content returns the editor HTML on request', () => {
  const { t } = fresh(); const { id } = t.createPage({ title: 'P', content: '> T\n  in' });
  assert.equal(t.getPageContent(id, 'html').content, '<div data-toggle="" data-open="true"><p>T</p><p>in</p></div>');
  assert.equal(t.getPageContent(id).content, 'T\nin');
});
test('update_page: rename, section, move, and it refuses to move a page into its own subpage', () => {
  const { t, db } = fresh();
  const a = t.createPage({ title: 'A' }).id, b = t.createPage({ title: 'B', parent_id: a }).id, c = t.createPage({ title: 'C' }).id;
  t.updatePage(c, { title: 'C2', favorite: true, section: 'Study' });
  const row = db.prepare('SELECT title,favorite,section_id,parent_id FROM pages WHERE id=?').get(c);
  assert.equal(row.title, 'C2'); assert.equal(row.favorite, 1); assert.ok(row.section_id); assert.equal(row.parent_id, null);
  t.updatePage(c, { parent_id: a }); assert.equal(db.prepare('SELECT parent_id,section_id FROM pages WHERE id=?').get(c).parent_id, a);
  assert.throws(() => t.updatePage(a, { parent_id: b }), /into itself/); assert.throws(() => t.updatePage(a, { parent_id: a }), /into itself/);
  assert.throws(() => t.updatePage(a, { title: '  ' }), /needs a title/); assert.throws(() => t.updatePage(a, { section: ' ' }), /blank/);
  t.updatePage(c, { parent_id: null, section: null }); assert.equal(db.prepare('SELECT parent_id FROM pages WHERE id=?').get(c).parent_id, null);
  const d = t.appendDailyNote('2026-12-10', 'x').id; assert.throws(() => t.updatePage(d, { title: 'x' }), /daily note/);
});
test('trash_page moves a page and its subpages to the Trash and restore_page brings them back', () => {
  const { t, db } = fresh(); const a = t.createPage({ title: 'A' }).id, b = t.createPage({ title: 'B', parent_id: a }).id;
  assert.equal(t.trashPage(a).trashed, true);
  assert.deepEqual(db.prepare('SELECT id,trashed FROM pages ORDER BY id').all().map(r => r.trashed), [1, 2]);
  assert.equal(t.searchPages('A').length, 0); assert.equal(t.trashPage(a).already, true);
  assert.throws(() => t.appendToPage(a, 'x'), /Trash/); assert.throws(() => t.editPageText(a, 'a', 'b'), /Trash/);
  t.restorePage(a); assert.deepEqual(db.prepare('SELECT trashed FROM pages ORDER BY id').all().map(r => r.trashed), [0, 0]);
  t.trashPage(b); t.trashPage(a); t.restorePage(b); // a child restored while its parent is still in the Trash comes back at the top level
  assert.deepEqual({ ...db.prepare('SELECT trashed,parent_id FROM pages WHERE id=?').get(b) }, { trashed: 0, parent_id: null });
  assert.throws(() => t.trashPage(t.appendDailyNote('2026-12-10', 'x').id), /Daily notes/);
});
test('update_task: change fields, clear the due date, and done queues the next repeat (keeping notes)', () => {
  const { t, db } = fresh(); const id = t.addTask({ title: 'Rent', due: '2026-01-31', repeat: 'monthly', notes: 'pay' }).id;
  t.updateTask(id, { title: 'Rent!', priority: 2, notes: 'pay early' });
  assert.deepEqual({ ...db.prepare('SELECT title,priority,notes FROM tasks WHERE id=?').get(id) }, { title: 'Rent!', priority: 2, notes: 'pay early' });
  const r = t.updateTask(id, { status: 'done' });
  assert.ok(r.next_task_id); assert.equal(db.prepare('SELECT due,notes FROM tasks WHERE id=?').get(r.next_task_id).due, '2026-02-28');
  assert.equal(t.updateTask(r.next_task_id, { due: null }).updated, true); assert.equal(db.prepare('SELECT due FROM tasks WHERE id=?').get(r.next_task_id).due, null);
  assert.throws(() => t.updateTask(id, { priority: 9 }), /0 to 3/); assert.throws(() => t.updateTask(id, { status: 'maybe' }), /status/);
  assert.throws(() => t.updateTask(id, { due: '2026-02-30' }), /real date/); assert.throws(() => t.updateTask(999, {}), /No task/);
  assert.throws(() => t.updateTask(id, { title: ' ' }), /needs a title/);
});
test('update_event / delete_event work on your own events and refuse Google ones', () => {
  const { t, db } = fresh(); const id = t.addEvent({ title: 'Lunch', start: '2026-12-10T12:00', end: '2026-12-10T13:00' }).id;
  t.updateEvent(id, { title: 'Late lunch', start: '2026-12-10T14:00', end: '2026-12-10T15:00', reminder: 5 });
  assert.deepEqual({ ...db.prepare('SELECT title,start,end,reminder FROM events WHERE id=?').get(id) }, { title: 'Late lunch', start: '2026-12-10T14:00', end: '2026-12-10T15:00', reminder: 5 });
  assert.throws(() => t.updateEvent(id, { end: '2026-12-10T13:00' }), /before start/); assert.throws(() => t.updateEvent(id, { reminder: 7 }), /reminder/);
  t.updateEvent(id, { all_day: true }); assert.deepEqual({ ...db.prepare('SELECT start,end,all_day FROM events WHERE id=?').get(id) }, { start: '2026-12-10', end: null, all_day: 1 });
  const g = Number(db.prepare("INSERT INTO events(title,start,ext) VALUES('G','2026-12-10T10:00','ics')").run().lastInsertRowid);
  assert.throws(() => t.updateEvent(g, { title: 'x' }), /Google/); assert.throws(() => t.deleteEvent(g), /Google/);
  assert.equal(t.deleteEvent(id).deleted, true); assert.throws(() => t.deleteEvent(id), /No event/);
});
test('delete_task removes one task and says so when it does not exist', () => {
  const { t } = fresh(); const id = t.addTask({ title: 'x' }).id;
  assert.equal(t.deleteTask(id).deleted, true); assert.throws(() => t.deleteTask(id), /No task/);
});
test('the old plain-text behaviour is unchanged: append_to_page keeps one paragraph per line', () => {
  const { t } = fresh(); const { id } = t.createPage({ title: 'P', content: 'one' }); t.appendToPage(id, 'two\nthree');
  assert.equal(t.getPage(id).text, 'one\ntwo\nthree'); assert.equal(stripTags(toHtml('a\nb')), 'a\nb');
});
test('the docs and the plugin no longer claim Claude cannot change things', () => {
  for (const f of ['README.md', 'claude-plugin/.claude-plugin/plugin.json', 'src/components/Settings.tsx']) assert.doesNotMatch(readFileSync(f, 'utf8'), /cannot delete anything|Cannot delete anything/i, f);
});
