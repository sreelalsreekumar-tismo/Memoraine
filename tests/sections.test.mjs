import test from 'node:test';
import assert from 'node:assert/strict';
import { freshApp } from './helpers.mjs';

test('adding a section stores its trimmed name; a blank name falls back to "New section"', async () => {
  const { api, q } = await freshApp();
  await api.addSection('  Study  '); await api.addSection('   ');
  assert.deepEqual(q('SELECT name FROM sections ORDER BY id').map(r => r.name), ['Study', 'New section']);
});

test('a new section starts open and can be collapsed and reopened', async () => {
  const { api, q } = await freshApp();
  const id = await api.addSection('Study');
  assert.equal(q('SELECT open FROM sections WHERE id=?', [id])[0].open, 1);
  await api.setSectionOpen(id, false); assert.equal(q('SELECT open FROM sections WHERE id=?', [id])[0].open, 0);
  await api.setSectionOpen(id, true); assert.equal(q('SELECT open FROM sections WHERE id=?', [id])[0].open, 1);
});

test('renaming changes the name, and an empty name is ignored', async () => {
  const { api, q } = await freshApp();
  const id = await api.addSection('Study');
  await api.renameSection(id, ' Exams '); assert.equal(q('SELECT name FROM sections')[0].name, 'Exams');
  await api.renameSection(id, '   '); assert.equal(q('SELECT name FROM sections')[0].name, 'Exams');
});

test('moving a page into a section and out again', async () => {
  const { api, q, page } = await freshApp();
  const s = await api.addSection('Study'), p = page('Maths');
  await api.movePageToSection(p, s); assert.equal(q('SELECT section_id FROM pages WHERE id=?', [p])[0].section_id, s);
  await api.movePageToSection(p, null); assert.equal(q('SELECT section_id FROM pages WHERE id=?', [p])[0].section_id, null);
});

test('moving a subpage makes it a top-level page in the section and its own subpages follow it', async () => {
  const { api, q, page } = await freshApp();
  const s = await api.addSection('Study'), top = page('Top'), sub = page('Sub', { parent_id: top }), leaf = page('Leaf', { parent_id: sub });
  await api.movePageToSection(sub, s);
  const r = q('SELECT id,parent_id,section_id FROM pages WHERE id IN (?,?)', [sub, leaf]);
  assert.equal(r.find(x => x.id === sub).parent_id, null);
  assert.equal(r.find(x => x.id === sub).section_id, s);
  assert.equal(r.find(x => x.id === leaf).parent_id, sub);
});

test('deleting a section keeps its pages and returns them to the plain list', async () => {
  const { api, q, page } = await freshApp();
  const s = await api.addSection('Study'), a = page('A', { section_id: s }), b = page('B', { section_id: s }), other = page('C');
  await api.deleteSection(s);
  assert.equal(q('SELECT COUNT(*) n FROM sections')[0].n, 0);
  assert.equal(q('SELECT COUNT(*) n FROM pages')[0].n, 3);
  assert.deepEqual(q('SELECT section_id FROM pages ORDER BY id').map(r => r.section_id), [null, null, null]);
  assert.ok(a && b && other);
});

test('deleting one section leaves the pages of another untouched', async () => {
  const { api, q, page } = await freshApp();
  const s1 = await api.addSection('Study'), s2 = await api.addSection('Work');
  const a = page('A', { section_id: s1 }), b = page('B', { section_id: s2 });
  await api.deleteSection(s1);
  assert.equal(q('SELECT section_id FROM pages WHERE id=?', [b])[0].section_id, s2);
  assert.equal(q('SELECT section_id FROM pages WHERE id=?', [a])[0].section_id, null);
});

test('trashing a page in a section and restoring it keeps it in that section', async () => {
  const { api, q, page } = await freshApp();
  const s = await api.addSection('Study'), p = page('A', { section_id: s });
  await api.trashPage(p); assert.equal(q('SELECT trashed FROM pages WHERE id=?', [p])[0].trashed, 1);
  await api.restorePage(p);
  const r = q('SELECT trashed,section_id FROM pages WHERE id=?', [p])[0]; assert.equal(r.trashed, 0); assert.equal(r.section_id, s);
});

test('a daily note never gets a section and is not listed with the sidebar pages', async () => {
  const { api, q } = await freshApp();
  const id = await api.openDailyNote('2026-12-09');
  assert.equal(q('SELECT section_id FROM pages WHERE id=?', [id])[0].section_id, null);
  assert.equal(q("SELECT COUNT(*) n FROM pages WHERE COALESCE(kind,'')=''")[0].n, 0);
});
