import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './helpers.mjs';
const require = createRequire(import.meta.url);
const { create } = require('../electron/mcp-tools.cjs');
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return { db, t: create(db) }; };
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };

test('list_pages / list_recent_pages / list_tags / rename_tag / get_backlinks', () => {
  const { t } = fresh();
  const a = t.createPage({ title: 'Alpha', content: 'one', section: 'Work' }).id, b = t.createPage({ title: 'Beta', content: 'two' }).id;
  t.updatePage(a, { tags: ['plan', 'q1'], favorite: true }); t.updatePage(b, { tags: ['plan'] });
  assert.deepEqual(t.listPages({ section: 'Work' }).map(p => p.title), ['Alpha']);
  assert.deepEqual(t.listPages({ tag: 'plan' }).map(p => p.title), ['Alpha', 'Beta']);
  assert.deepEqual(t.listPages({ favorites: true }).map(p => p.title), ['Alpha']);
  assert.throws(() => t.listPages({ section: 'Nope' }), /No section/);
  assert.equal(t.listRecentPages(1).length, 1);
  assert.deepEqual(t.listTags(), [{ tag: 'plan', pages: 2 }, { tag: 'q1', pages: 1 }]);
  assert.equal(t.renameTag('plan', 'q1').renamed, 2);
  assert.deepEqual(t.listTags(), [{ tag: 'q1', pages: 2 }]);
  assert.deepEqual(t.getBacklinks(a), []);
});
test('get_backlinks finds [[ ]] links', () => {
  const { db, t } = fresh();
  const a = t.createPage({ title: 'Target' }).id, b = t.createPage({ title: 'Linker' }).id;
  db.prepare('UPDATE pages SET content=? WHERE id=?').run(`<p><span data-page-link="${a}">Target</span></p>`, b);
  assert.deepEqual(t.getBacklinks(a).map(p => p.title), ['Linker']);
});
test('duplicate_page copies without task links; trash listing; covers', () => {
  const { db, t } = fresh();
  const a = t.createPage({ title: 'Plan', content: 'hi', section: 'S' }).id;
  db.prepare('UPDATE pages SET content=? WHERE id=?').run('<ul data-type="taskList"><li data-checked="false" data-task-id="7"><p>x</p></li></ul>', a);
  const c = t.duplicatePage(a); assert.equal(c.title, 'Plan (copy)');
  const copy = db.prepare('SELECT content,section_id FROM pages WHERE id=?').get(c.id);
  assert.ok(!copy.content.includes('data-task-id') && copy.section_id);
  t.setPageCover(a, 'ocean'); assert.equal(db.prepare('SELECT cover FROM pages WHERE id=?').get(a).cover, 'grad:ocean');
  assert.throws(() => t.setPageCover(a, 'neon'), /cover must be/); t.setPageCover(a, ''); assert.equal(db.prepare('SELECT cover FROM pages WHERE id=?').get(a).cover, '');
  t.trashPage(a); assert.deepEqual(t.listTrash().map(p => p.id), [a]);
  assert.throws(() => t.duplicatePage(a), /Trash/);
});
test('sections: create, rename, delete keeps pages', () => {
  const { db, t } = fresh();
  const s = t.createSection('Study'); assert.throws(() => t.createSection('study'), /already/);
  const p = t.createPage({ title: 'P', section: 'Study' }).id;
  t.renameSection(s.id, 'School'); assert.equal(t.listSections()[0].name, 'School');
  assert.deepEqual(t.deleteSection(s.id), { id: s.id, deleted: true, pages_kept: 1 });
  assert.equal(db.prepare('SELECT section_id FROM pages WHERE id=?').get(p).section_id, null);
});
test('templates: save a page, make a page from it, list', () => {
  const { t } = fresh();
  const a = t.createPage({ title: 'Weekly review', content: '# Wins\n- one' }).id;
  const tpl = t.savePageAsTemplate(a); assert.equal(t.listTemplates()[0].name, 'Weekly review');
  const made = t.createPageFromTemplate(tpl.id, { title: 'Review 12', section: 'Work' });
  assert.match(t.getPage(made.id).text ?? t.getPageContent(made.id).content, /Wins/); assert.equal(made.section, 'Work');
  assert.throws(() => t.createPageFromTemplate(999), /No template/);
});
test('tasks: get, search, add_tasks (all or none), reopen, skip', () => {
  const { db, t } = fresh();
  const { ids } = t.addTasks([{ title: 'Buy milk', notes: 'oat' }, { title: 'Call Ravi', due: today(), repeat: 'weekdays' }]); assert.equal(ids.length, 2);
  assert.throws(() => t.addTasks([{ title: 'ok' }, { title: '' }]), /needs a title/); assert.equal(db.prepare('SELECT COUNT(*) n FROM tasks').get().n, 2);
  assert.equal(t.getTask(ids[0]).title, 'Buy milk'); assert.throws(() => t.getTask(999), /No task/);
  assert.deepEqual(t.searchTasks('oat').map(x => x.title), ['Buy milk']); assert.deepEqual(t.searchTasks('ravi').map(x => x.id), [ids[1]]);
  t.completeTask(ids[0]); assert.equal(t.searchTasks('milk').length, 0); assert.equal(t.searchTasks('milk', { status: 'done' }).length, 1);
  assert.deepEqual(t.reopenTask(ids[0]), { id: ids[0], reopened: true }); assert.equal(t.getTask(ids[0]).status, 'todo');
  const sk = t.skipTask(ids[1]); assert.ok(sk.next > today()); assert.equal(db.prepare('SELECT COUNT(*) n FROM tasks WHERE title=?').get('Call Ravi').n, 1);
  assert.throws(() => t.skipTask(ids[0]), /Only a repeating/);
});
test('events: get and search; agenda and overview', () => {
  const { t } = fresh();
  const e = t.addEvent({ title: 'Dentist', start: today() + 'T10:00' }).id; t.addTask({ title: 'Pay rent', due: today() }); t.addTask({ title: 'Late', due: '2020-01-01' });
  t.appendDailyNote(today(), 'went well');
  assert.equal(t.getEvent(e).title, 'Dentist'); assert.deepEqual(t.searchEvents('dent').map(x => x.id), [e]); assert.throws(() => t.getEvent(99), /No event/);
  const ag = t.getAgenda(today());
  assert.equal(ag.events.length, 1); assert.deepEqual(ag.tasks_due.map(x => x.title), ['Pay rent']); assert.deepEqual(ag.overdue.map(x => x.title), ['Late']); assert.match(ag.daily_note.preview, /went well/);
  assert.equal(t.getAgenda('2020-02-02').overdue, undefined); assert.throws(() => t.getAgenda('tomorrow'), /YYYY-MM-DD/);
  const o = t.getOverview(); assert.equal(o.open_tasks, 2); assert.equal(o.overdue, 1); assert.equal(o.due_today, 1); assert.equal(o.events_today, 1); assert.equal(o.pages, 0);
});
