import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create, toHtml, stripTags } = require('../electron/mcp-tools.cjs');
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return { db, t: create(db) }; };
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('markdown becomes editor HTML, and HTML in the text is escaped', () => {
  assert.equal(toHtml('# Title\nhello\n\n- a\n- b'), '<h1>Title</h1><p>hello</p><ul><li><p>a</p></li><li><p>b</p></li></ul>');
  assert.equal(toHtml('<script>x</script>'), '<p>&lt;script&gt;x&lt;/script&gt;</p>');
  assert.equal(stripTags(toHtml('# T\nbody')), 'T\nbody');
});

test('create_page stores the page, makes it searchable, and files it in a section (created once, matched ignoring case)', () => {
  const { t, db } = fresh();
  const a = t.createPage({ title: 'Calculus', content: 'limits and derivatives', section: 'Study' });
  const b = t.createPage({ title: 'Physics', section: 'study' });
  assert.equal(a.section, 'Study'); assert.equal(b.section, 'Study');
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sections').get().n, 1);
  assert.deepEqual(t.searchPages('derivatives').map(p => p.title), ['Calculus']);
  assert.deepEqual(t.listSections().map(s => ({ ...s })), [{ id: 1, name: 'Study', pages: 2 }]);
});

test('search matches titles too, treats % and _ literally, and ignores trashed pages and daily notes', () => {
  const { t, db } = fresh();
  t.createPage({ title: '100% done', content: 'x' }); t.createPage({ title: 'plain' });
  const gone = t.createPage({ title: 'secret plan' }); db.prepare('UPDATE pages SET trashed=1 WHERE id=?').run(gone.id);
  t.appendDailyNote('2026-01-01', 'secret diary');
  assert.deepEqual(t.searchPages('100%').map(p => p.title), ['100% done']);
  assert.equal(t.searchPages('%').length, 1);
  assert.equal(t.searchPages('secret').length, 0);
});

test('a subpage goes under its parent and not in a section; a missing parent is refused', () => {
  const { t, db } = fresh();
  const p = t.createPage({ title: 'Parent', section: 'Study' });
  const c = t.createPage({ title: 'Child', parent_id: p.id, section: 'Study' });
  const row = db.prepare('SELECT parent_id,section_id FROM pages WHERE id=?').get(c.id);
  assert.equal(row.parent_id, p.id); assert.equal(row.section_id, null);
  assert.throws(() => t.createPage({ title: 'x', parent_id: 999 }), /No page with id 999/);
});

test('get_page returns readable text; unknown ids give a clear error', () => {
  const { t } = fresh();
  const p = t.createPage({ title: 'Notes', content: '# Plan\n- one\n- two' });
  assert.equal(t.getPage(p.id).text, 'Plan\none\ntwo');
  assert.throws(() => t.getPage(42), /No page with id 42/);
});

test('append_to_page adds to the end and keeps search working; trashed pages are refused', () => {
  const { t, db } = fresh();
  const p = t.createPage({ title: 'Log', content: 'first' });
  t.appendToPage(p.id, 'second');
  assert.equal(t.getPage(p.id).text, 'first\nsecond');
  assert.equal(t.searchPages('second').length, 1);
  db.prepare('UPDATE pages SET trashed=1 WHERE id=?').run(p.id);
  assert.throws(() => t.appendToPage(p.id, 'more'), /Trash/);
});

test('daily notes: read before writing is empty; append creates one note per day and shows as written', () => {
  const { t, db } = fresh();
  assert.deepEqual(t.getDailyNote('2026-12-09'), { day: '2026-12-09', exists: false, text: '' });
  t.appendDailyNote('2026-12-09', 'did the thing'); t.appendDailyNote('2026-12-09', 'and another');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pages WHERE kind='daily'").get().n, 1);
  assert.equal(t.getDailyNote('2026-12-09').text, 'did the thing\nand another');
  assert.equal(db.prepare("SELECT COUNT(*) n FROM pages WHERE kind='daily' AND length(trim(text))>0").get().n, 1); // the calendar circle rule
  assert.throws(() => t.appendDailyNote('12/09/2026', 'x'), /YYYY-MM-DD/);
  assert.throws(() => t.getDailyNote('2026-13-45'), /YYYY-MM-DD/);
});

test('tasks: add, list by filter, complete', () => {
  const { t } = fresh();
  t.addTask({ title: 'today one', due: day(0) }); t.addTask({ title: 'late', due: day(-3) }); t.addTask({ title: 'someday' });
  assert.equal(t.listTasks().length, 3);
  assert.deepEqual(t.listTasks({ filter: 'today' }).map(x => x.title), ['today one']);
  assert.deepEqual(t.listTasks({ filter: 'overdue' }).map(x => x.title), ['late']);
  const id = t.listTasks({ filter: 'today' })[0].id;
  assert.deepEqual(t.completeTask(id), { id, done: true, next_task_id: null });
  assert.deepEqual(t.completeTask(id), { id, already: true });
  assert.equal(t.listTasks({ filter: 'done' }).length, 1); assert.equal(t.listTasks().length, 2);
});

test('completing a repeating task creates the next one, like the app does', () => {
  const { t } = fresh();
  const { id } = t.addTask({ title: 'water plants', due: '2026-12-09T08:00', repeat: 'weekly' });
  const r = t.completeTask(id);
  const next = t.listTasks().find(x => x.id === r.next_task_id);
  assert.equal(next.due, '2026-12-16T08:00'); assert.equal(next.repeat, 'weekly');
});

test('task input is validated', () => {
  const { t } = fresh();
  assert.throws(() => t.addTask({ title: '  ' }), /title/);
  assert.throws(() => t.addTask({ title: 'x', due: 'tomorrow' }), /YYYY-MM-DD/);
  assert.throws(() => t.addTask({ title: 'x', priority: 9 }), /priority/);
  assert.throws(() => t.addTask({ title: 'x', repeat: 'hourly' }), /repeat/);
  assert.throws(() => t.listTasks({ filter: 'nope' }), /filter/);
  assert.throws(() => t.completeTask(77), /No task/);
});

test('events: add timed and all-day, list a range in time order with repeats expanded', () => {
  const { t } = fresh();
  t.addEvent({ title: 'Lunch', start: '2026-12-09T12:00', end: '2026-12-09T13:00' });
  t.addEvent({ title: 'Holiday', start: '2026-12-09T15:00', all_day: true });
  t.addEvent({ title: 'Standup', start: '2026-12-07T09:30', repeat: 'daily' });
  const r = t.listEvents('2026-12-08', '2026-12-09');
  assert.deepEqual(r.map(e => `${e.date} ${e.time} ${e.title}`), ['2026-12-08 09:30 Standup', '2026-12-09 all day Holiday', '2026-12-09 09:30 Standup', '2026-12-09 12:00 Lunch']);
});

test('event input is validated, and a date-only start gets 09:00', () => {
  const { t, db } = fresh();
  const { id } = t.addEvent({ title: 'Dentist', start: '2026-12-10' });
  assert.equal(db.prepare('SELECT start FROM events WHERE id=?').get(id).start, '2026-12-10T09:00');
  assert.throws(() => t.addEvent({ title: 'x', start: 'soon' }), /start/);
  assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-10', reminder: 7 }), /reminder/);
  assert.throws(() => t.addEvent({ title: '', start: '2026-12-10' }), /title/);
  assert.throws(() => t.listEvents('2026-12-10', '2026-12-01'), /before/);
  assert.throws(() => t.listEvents('2020-01-01', '2026-01-01'), /year/);
});

test('a section is not created for a subpage or for a blank name', () => {
  const { t, db } = fresh();
  const p = t.createPage({ title: 'Parent' });
  t.createPage({ title: 'Child', parent_id: p.id, section: 'Work' });
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sections').get().n, 0);
  assert.throws(() => t.createPage({ title: 'x', section: '   ' }), /blank/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sections').get().n, 0);
  assert.throws(() => t.createPage({ title: 'x', parent_id: 999, section: 'Work' }), /No page/);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM sections').get().n, 0);
});

test('dates and times must be real, with nothing extra on the end', () => {
  const { t } = fresh();
  for (const due of ['2026-01-01xyz', '2026-01-01T99:99', '2026-02-30', '2026-13-01', 'T10:00', '2026-01-01T10:00:00'])
    assert.throws(() => t.addTask({ title: 'x', due }), /due/, due);
  assert.doesNotThrow(() => t.addTask({ title: 'ok', due: '2026-02-28T23:59' }));
  assert.throws(() => t.addEvent({ title: 'x', start: '2026-13-45T10:00' }), /start/);
  assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-10T25:00' }), /start/);
  assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-10T10:00', end: '2026-12-10' }), /end/);
  assert.throws(() => t.addEvent({ title: 'x', start: '2026-12-10T10:00', end: '2026-12-10T09:00' }), /before start/);
  assert.doesNotThrow(() => t.addEvent({ title: 'ok', start: '2026-12-10T10:00', end: '2026-12-10T10:00' }));
});

test('list_events only looks at events that can fall in the range', () => {
  const { t, db } = fresh();
  for (let i = 0; i < 2000; i++) db.prepare("INSERT INTO events(title,start,ext) VALUES(?,?, 'ics')").run('old ' + i, '2025-01-01T10:00');
  t.addEvent({ title: 'inside', start: '2026-12-09T10:00' }); t.addEvent({ title: 'later', start: '2027-06-01T10:00' }); t.addEvent({ title: 'daily', start: '2025-03-01T08:00', repeat: 'daily' });
  const t0 = Date.now(), r = t.listEvents('2026-12-01', '2026-12-31');
  assert.ok(Date.now() - t0 < 1000, 'took too long');
  assert.equal(r.filter(e => e.title === 'inside').length, 1); assert.equal(r.filter(e => e.title === 'later').length, 0); assert.equal(r.filter(e => e.title === 'daily').length, 31);
  assert.equal(r.filter(e => e.title.startsWith('old')).length, 0);
});

test('pages can only be moved to the Trash (restorable); there is no tool to delete a page for good or empty the Trash', () => {
  const { t } = fresh();
  assert.deepEqual(Object.keys(t).filter(k => /forever|purge|empty|drop|wipe|destroy/i.test(k)), []);
  assert.ok(typeof t.trashPage === 'function' && typeof t.restorePage === 'function');
  assert.equal(Object.keys(t).includes('deletePage'), false);
});

test('end to end: the real server answers over MCP the way Claude Code would use it', async () => {
  const { Client } = await import('@modelcontextprotocol/sdk/client/index.js');
  const { StdioClientTransport } = await import('@modelcontextprotocol/sdk/client/stdio.js');
  const dir = mkdtempSync(path.join(tmpdir(), 'mem-mcp-')), file = path.join(dir, 'memoraine.db');
  const seed = new DatabaseSync(file); migrate(seed); seed.close();
  const client = new Client({ name: 'test', version: '0' });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve('electron/mcp.cjs')], env: { ...process.env, MEMORAINE_DB: file } }));
  try {
    const names = (await client.listTools()).tools.map(x => x.name).sort();
    assert.deepEqual(names, ['add_database', 'add_event', 'add_image', 'add_nudge', 'add_task', 'add_tasks', 'append_to_daily_note', 'append_to_page', 'complete_task', 'create_page', 'create_page_from_template', 'create_section', 'delete_block', 'delete_event', 'delete_nudge', 'delete_section', 'delete_task', 'delete_template', 'duplicate_page', 'edit_page_text', 'get_agenda', 'get_backlinks', 'get_block', 'get_daily_note', 'get_databases', 'get_event', 'get_format_guide', 'get_overview', 'get_page', 'get_page_blocks', 'get_page_content', 'get_settings', 'get_task', 'insert_blocks', 'insert_into_page', 'list_daily_notes', 'list_events', 'list_nudges', 'list_pages', 'list_recent_pages', 'list_sections', 'list_tags', 'list_tasks', 'list_templates', 'list_trash', 'move_blocks', 'rename_section', 'rename_tag', 'reopen_task', 'replace_block', 'replace_page_content', 'restore_page', 'save_page_as_template', 'search_events', 'search_pages', 'search_tasks', 'set_block_state', 'set_page_cover', 'skip_event_day', 'skip_task', 'trash_page', 'update_block', 'update_database', 'update_event', 'update_nudge', 'update_page', 'update_settings', 'update_task']);
    const call = async (name, args) => { const r = await client.callTool({ name, arguments: args }); return { err: !!r.isError, text: r.content[0].text }; };
    const made = await call('create_page', { title: 'From Claude', content: 'hello world', section: 'Study' });
    assert.ok(!made.err); const id = JSON.parse(made.text).id;
    assert.match((await call('get_page', { id })).text, /hello world/);
    assert.match((await call('search_pages', { query: 'hello' })).text, /From Claude/);
    // every option has to come through the server, not only through the functions behind it
    const get = async (name, args = {}) => { const r = await call(name, args); assert.ok(!r.err, r.text); return JSON.parse(r.text); };
    const gym = (await get('add_event', { title: 'Gym', start: '2026-12-07T18:00', repeat: 'daily', until: '2026-12-10' })).id; assert.equal((await get('get_event', { id: gym })).until, '2026-12-10');
    await get('update_event', { id: gym, until: '2026-12-09' }); await get('skip_event_day', { id: gym, day: '2026-12-08' }); assert.deepEqual((await get('list_events', { from: '2026-12-01', to: '2026-12-31' })).map(e => e.date), ['2026-12-07', '2026-12-09']);
    await get('skip_event_day', { id: gym, day: '2026-12-08', restore: true }); assert.equal((await get('list_events', { from: '2026-12-01', to: '2026-12-31' })).length, 3);
    const tea = (await get('add_nudge', { title: 'Tea', times: ['16:00'], repeat: 'weekdays', icon: '☕' })).id; await get('update_nudge', { id: tea, active: false, times: ['15:00', '10:00'] });
    assert.deepEqual(await get('list_nudges'), [{ id: tea, title: 'Tea', icon: '☕', times: ['10:00', '15:00'], repeat: 'days:1,2,3,4,5', active: false }]); await get('delete_nudge', { id: tea });
    const bad = await call('get_page', { id: 999 });
    assert.ok(bad.err); assert.match(bad.text, /No page/);
    // what the server wrote is visible to the app's own database connection
    const check = new DatabaseSync(file);
    assert.equal(check.prepare('SELECT title FROM pages WHERE id=?').get(id).title, 'From Claude'); check.close();
  } finally { await client.close(); }
});
