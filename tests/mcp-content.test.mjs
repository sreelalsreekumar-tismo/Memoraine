import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create, COLORS } = require('../electron/mcp-tools.cjs'), dbs = require('../electron/databases.cjs'), settings = require('../electron/settings.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-content-'));
const fresh = opts => { const db = new DatabaseSync(':memory:'); migrate(db); return { db, t: create(db, opts), html: id => db.prepare('SELECT content FROM pages WHERE id=?').get(id).content, text: id => db.prepare('SELECT text FROM pages WHERE id=?').get(id).text }; };
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

test('databases: made, read and changed with column names and labels; the text of the page has them too', () => {
  const { t, html, text } = fresh(), id = t.createPage({ title: 'Projects', content: 'Intro' }).id;
  t.addDatabase(id, { columns: [{ name: 'Name' }, { name: 'Status', type: 'select', options: ['To do', 'Done'] }, { name: 'Cost', type: 'number' }, { name: 'Tags', type: 'multiselect' }, { name: 'Due', type: 'date' }, { name: 'Paid', type: 'checkbox' }],
    rows: [{ Name: 'A "quoted" <b> & more', Status: 'to do', Cost: 12.5, Tags: ['x', 'y'], Due: '2026-12-31', Paid: true }, { name: 'Second', Status: 'Waiting' }], view: 'board', group_by: 'Status' });
  let d = t.getDatabases(id).databases[0];
  assert.deepEqual([d.view, d.group_by, d.columns.map(c => c.type)], ['board', 'Status', ['text', 'select', 'number', 'multiselect', 'date', 'checkbox']]);
  assert.deepEqual(d.rows[0].cells, { Name: 'A "quoted" <b> & more', Status: 'To do', Cost: '12.5', Tags: ['x', 'y'], Due: '2026-12-31', Paid: true });
  assert.deepEqual(d.rows[1].cells, { Name: 'Second', Status: 'Waiting', Cost: null, Tags: [], Due: null, Paid: false }); assert.deepEqual(d.columns[1].options, ['To do', 'Done', 'Waiting'], 'a new label becomes a choice');
  assert.match(text(id), /Intro[\s\S]*A "quoted" <b> & more \| To do/); assert.equal(t.searchPages('quoted').length, 1); assert.doesNotMatch(html(id), /data-db="[^"]*[<>]/, 'nothing that looks like a tag inside the attribute');
  const [one, two] = d.rows.map(r => r.id);
  const r = t.updateDatabase(id, 0, { update_rows: [{ id: one, cells: { Status: 'Done', Due: null }, struck: true }], add_rows: [{ Name: 'Third' }], delete_rows: [two], add_columns: [{ name: 'Link', type: 'url' }], update_columns: [{ column: 'Cost', name: 'Price' }], sort: { column: 'Name', direction: 'desc' }, filters: [{ column: 'Status', op: 'is', value: 'done' }], view: 'table' });
  d = t.getDatabases(id).databases[0]; assert.deepEqual(d.rows.map(x => [x.cells.Name, x.cells.Status, x.struck]), [['A "quoted" <b> & more', 'Done', true], ['Third', null, undefined]]); assert.deepEqual(r.new_row_ids, [d.rows[1].id]);
  assert.deepEqual([d.columns.map(c => c.name).join(), d.sort, d.filters, d.view], ['Name,Status,Price,Tags,Due,Paid,Link', { column: 'Name', direction: 'desc' }, [{ column: 'Status', op: 'is', value: 'Done' }], 'table']);
  t.updateDatabase(id, 0, { delete_columns: ['Status', 'Name'], filters: undefined }); d = t.getDatabases(id).databases[0]; assert.deepEqual([d.sort, d.filters, d.group_by], [undefined, undefined, undefined], 'nothing is left pointing at a column that is gone');
  assert.equal(t.getPageBlocks(id).blocks.at(-1).type, 'database');
});

test('databases: a mistake in any part of a change leaves the page as it was', () => {
  const { t, html } = fresh(), id = t.createPage({ title: 'P' }).id; t.addDatabase(id, { columns: [{ name: 'N', type: 'number' }, { name: 'D', type: 'date' }], rows: [{ N: 1 }] }); const before = html(id);
  for (const [change, why] of [[{ add_rows: [{ N: 5 }, { N: 'five' }] }, /number column/], [{ add_rows: [{ D: '2026-02-30' }] }, /date column/], [{ add_rows: [{ Nope: 1 }] }, /No column called "Nope".*N, D/], [{ delete_rows: ['zz'] }, /No row/], [{ add_columns: [{ name: 'n' }] }, /already a column/], [{ view: 'board' }, /needs a select/],
    [{ group_by: 'N' }, /select column/], [{ delete_columns: ['N', 'D'] }, /at least one column/], [{ filters: [{ column: 'N', op: 'contains', value: 1 }] }, /can be eq/], [{ filters: [{ column: 'N', op: 'gt' }] }, /needs a value/], [{ update_columns: [{ column: 'N', type: 'money' }] }, /type must be/]]) assert.throws(() => t.updateDatabase(id, 0, change), why);
  assert.throws(() => t.updateDatabase(id, 3, {}), /count from 0 to 0/); assert.throws(() => t.updateDatabase(t.createPage({ title: 'E' }).id, 0, {}), /no database on this page/); assert.equal(html(id), before);
});

test('databases: another type for a column keeps what fits and says how many values were emptied', () => {
  const { t } = fresh(), id = t.createPage({ title: 'P' }).id, col = () => t.getDatabases(id).databases[0], vals = () => col().rows.map(r => r.cells.V);
  t.addDatabase(id, { columns: [{ name: 'V' }], rows: [{ V: '12' }, { V: 'abc' }, {}] });
  assert.equal(t.updateDatabase(id, 0, { update_columns: [{ column: 'V', type: 'select' }] }).values_emptied, undefined); assert.deepEqual(vals(), ['12', 'abc', null]); assert.deepEqual(col().columns[0].options, ['12', 'abc']);
  t.updateDatabase(id, 0, { update_columns: [{ column: 'V', type: 'multiselect' }] }); assert.deepEqual(vals(), [['12'], ['abc'], []]);
  t.updateDatabase(id, 0, { update_columns: [{ column: 'V', type: 'text' }] }); assert.deepEqual(vals(), ['12', 'abc', null]); assert.equal(col().columns[0].options, undefined);
  assert.equal(t.updateDatabase(id, 0, { update_columns: [{ column: 'V', type: 'number' }] }).values_emptied, 1); assert.deepEqual(vals(), ['12', null, null]);
});

test('databases: one saved by the app, with a ">" that was not escaped, is found; two on a page are told apart', () => {
  const { db, t } = fresh(), id = t.createPage({ title: 'P' }).id, j = JSON.stringify({ columns: [{ id: 'a', name: 'A', type: 'text' }, { id: 'b', name: 'A', type: 'text' }], rows: [{ id: 'r', cells: { a: 'x > y', b: '2' } }] }).replace(/"/g, '&quot;');
  db.prepare('UPDATE pages SET content=? WHERE id=?').run(`<p>a</p><div data-db="${j}" data-database=""></div>`, id); t.addDatabase(id, { columns: [{ name: 'B' }] });
  const [x, y] = t.getDatabases(id).databases; assert.deepEqual(x.rows[0].cells, { a: 'x > y', b: '2' }, 'columns with the same name go by id'); assert.equal(y.columns[0].name, 'B');
  t.updateDatabase(id, 1, { add_rows: [{ B: 'here' }] }); assert.equal(t.getDatabases(id).databases[1].rows[0].cells.B, 'here'); assert.throws(() => t.updateDatabase(id, 0, { add_rows: [{ A: 1 }] }), /use the column id/);
});

test('blocks: read one, replace one of any kind and put it back; a list item stays a list item', () => {
  const { t, html } = fresh(), id = t.createPage({ title: 'P', content: 'Plain\n\n| A | B |\n|---|---|\n| 1 | 2 |\n\n- one\n- two' }).id, before = html(id);
  assert.match(t.getBlock(id, '1').html, /^<table>[\s\S]*<\/table>$/);
  const r = t.replaceBlock(id, '1', t.getBlock(id, '1').html.replace('<p>2</p>', '<p>3</p>'), { format: 'html' }); assert.match(html(id), /<p>3<\/p>/); t.replaceBlock(id, '1', r.undo_html, { format: 'html' }); assert.equal(html(id), before);
  t.replaceBlock(id, '0', '## Heading', { expect: 'Plain' }); assert.match(html(id), /^<h2>Heading<\/h2><table>/); assert.throws(() => t.replaceBlock(id, '0', 'x', { expect: 'Plain' }), /does not contain/);
  t.replaceBlock(id, '2.1', '- two\n- three'); assert.match(html(id), /<ul><li><p>one<\/p><\/li><li><p>two<\/p><\/li><li><p>three<\/p><\/li><\/ul>$/); assert.throws(() => t.replaceBlock(id, '2.1', 'words'), /list items/);
});

test('to-dos and toggles: ticking one that is a task finishes the task as well, and back', () => {
  const { db, t, html } = fresh(), task = t.addTask({ title: 'Water', due: '2026-12-29', repeat: 'daily' }).id, id = t.createPage({ title: 'P', content: '- [ ] a\n- [ ] b\n\n> T\n  in' }).id;
  t.setBlockState(id, '0.0', { checked: true }); assert.deepEqual(t.getPageBlocks(id).blocks[0].children.map(b => !!b.checked), [true, false]); assert.match(html(id), /<li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked="checked">/);
  t.setBlockState(id, '1', { open: false }); assert.equal(t.getPageBlocks(id).blocks[1].open, false);
  assert.throws(() => t.setBlockState(id, '1', { checked: true }), /not a to-do/); assert.throws(() => t.setBlockState(id, '0.0', { open: true }), /not a toggle/); assert.throws(() => t.setBlockState(id, '0.0', {}), /Give checked/);
  t.replaceBlock(id, '0.1', `<li data-checked="false" data-type="taskItem" data-task-id="${task}"><label><input type="checkbox"><span></span></label><div><p>b</p></div></li>`, { format: 'html' });
  const r = t.setBlockState(id, '0.1', { checked: true }); assert.equal(r.task_id, task); assert.equal(t.getTask(task).status, 'done'); assert.equal(t.getTask(r.next_task_id).due, '2026-12-30');
  t.setBlockState(id, '0.1', { checked: false }); assert.equal(t.getTask(task).status, 'todo'); assert.equal(db.prepare('SELECT COUNT(*) n FROM tasks').get().n, 2);
});

test('pictures: a real picture file goes into the page or on the cover; anything else is refused', () => {
  const { db, t, html } = fresh(), id = t.createPage({ title: 'P', content: 'a\n\nb' }).id, dir = tmp(), f = (n, b) => { const p = path.join(dir, n); fs.writeFileSync(p, b); return p; };
  t.addImage(id, f('dot.png', PNG), { alt: 'A "dot"', block: '0' }); assert.match(html(id), /^<p>a<\/p><img src="data:image\/png;base64,[^"]+" alt="A &quot;dot&quot;"><p>b<\/p>$/);
  t.setPageCoverImage(id, f('c.png', PNG)); assert.match(db.prepare('SELECT cover FROM pages').get().cover, /^data:image\/png;base64,/);
  const before = html(id);
  assert.throws(() => t.addImage(id, f('secret.png', 'password=1')), /not a PNG/); assert.throws(() => t.addImage(id, path.join(dir, 'none.png')), /no file/); assert.throws(() => t.addImage(id, 'dot.png'), /full path/); assert.throws(() => t.addImage(id, dir), /no file/);
  assert.throws(() => t.addImage(id, f('big.png', Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]))), /too large/); assert.equal(html(id), before);
});

test('event colours, daily notes, templates and Markdown reading', () => {
  const { t } = fresh(), e = t.addEvent({ title: 'E', start: '2026-12-30T10:00', color: 'red' }).id, plain = t.addEvent({ title: 'F', start: '2026-12-30T10:00' }).id;
  assert.equal(t.getEvent(e).color, 'red'); assert.equal(t.getEvent(plain).color, 'standard'); t.updateEvent(e, { title: 'E2' }); assert.equal(t.getEvent(e).color, 'red', 'kept'); t.updateEvent(e, { color: 'blue' }); assert.equal(t.getEvent(e).color, 'blue'); assert.throws(() => t.updateEvent(e, { color: 'pink' }), /color must be/);
  const editor = fs.readFileSync('src/components/EventEditor.tsx', 'utf8'); for (const c of Object.values(COLORS).slice(1)) assert.ok(editor.includes(c), `${c} is offered in the app`);
  t.appendDailyNote('2026-12-28', 'Called the bank'); t.appendDailyNote('2026-12-29', 'Lunch'); t.appendDailyNote('2026-12-30', '');
  assert.deepEqual(t.listDailyNotes().map(d => d.day), ['2026-12-29', '2026-12-28']); assert.deepEqual(t.listDailyNotes({ query: 'BANK' }).map(d => d.day), ['2026-12-28']); assert.deepEqual(t.listDailyNotes({ from: '2026-12-29' }).map(d => d.day), ['2026-12-29']);
  const p = t.createPage({ title: 'P', content: '## Head\n\n- a\n- b' }).id, tpl = t.savePageAsTemplate(p, 'Mine').id; assert.match(t.getPageContent(p, 'markdown').content, /^## Head\n\n- a\n- b/);
  assert.equal(t.deleteTemplate(tpl).name, 'Mine'); assert.deepEqual(t.listTemplates(), []); assert.throws(() => t.deleteTemplate(tpl), /No template/);
});

test('settings: Claude and the app use the same file, only offered values are taken, and the rest of the file stays', () => {
  const file = path.join(tmp(), 'settings.json'), { t } = fresh({ settingsFile: file });
  assert.deepEqual(t.getSettings(), { popups: true, minutes_before_task: 10, time_for_tasks_without_time: '09:00', morning_brief: true, morning_brief_time: '08:30' });
  settings.save(file, { snoozed: [{ title: 'x', at: 1 }], appTheme: 'dark' }); t.updateSettings({ minutes_before_task: 30, morning_brief: false });
  const s = settings.load(file); assert.deepEqual([s.taskLead, s.dailyBrief, s.appTheme, s.snoozed.length, s.popups], [30, false, 'dark', 1, true]);
  assert.throws(() => t.updateSettings({ minutes_before_task: 7 }), /0, 5, 10, 15, 30/); settings.save(file, { taskLead: 7, briefTime: '03:00' }); assert.deepEqual([settings.load(file).taskLead, settings.load(file).briefTime], [30, '08:30']);
  assert.deepEqual(fs.readdirSync(path.dirname(file)), ['settings.json'], 'no half files are left'); assert.throws(() => fresh().t.getSettings(), /cannot be reached/);
});

test('the format guide: every piece of HTML in it is read back as the block it says', () => {
  const { t } = fresh(), g = t.getFormatGuide(), lines = n => g.split('\n').find(l => l.startsWith(n)).replace(/^.*?(?=<)/, '').replace(/(>)\s{3,}.*$/, '$1');
  for (const [n, type] of [['Callout', 'callout'], ['Quote', 'quote'], ['Toggle', 'toggle'], ['Link to a page', 'paragraph'], ['To-do that is a task', 'list'], ['Table', 'table']]) {
    const id = t.createPage({ title: n }).id; t.replacePageContent(id, lines(n), 'html'); assert.deepEqual(t.getPageBlocks(id).blocks.map(b => b.type), [type], n);
  }
});
