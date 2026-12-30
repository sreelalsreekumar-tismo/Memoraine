// More tools for Claude: browsing pages, tags, sections, templates, trash, task and event lookups, and day overviews.
const { iso } = require('./dates.cjs');
const tagsLib = require('./tags.cjs');
const { nextRepeat } = require('./repeat.cjs');
const nudges = require('./nudges.cjs');

const COVERS = ['sunrise', 'ocean', 'lavender', 'forest', 'dusk', 'slate', 'sand', 'rose'];
const like = s => `%${String(s).replace(/[%_\\]/g, m => '\\' + m)}%`;
const lim = (n, d = 50, max = 200) => Math.min(Math.max(Number.isInteger(n) ? n : d, 1), max);

function create(db, base) {
  const all = (sql, p = []) => db.prepare(sql).all(...p);
  const one = (sql, p = []) => db.prepare(sql).get(...p);
  const run = (sql, p = []) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };
  const live = "trashed=0 AND COALESCE(kind,'')=''";
  const sectionId = name => { const n = String(name ?? '').trim(); if (!n) throw new Error('A section needs a name'); return one('SELECT id FROM sections WHERE lower(name)=lower(?)', [n])?.id; };
  const needPage = (id, trashedOk = false) => { const p = one('SELECT id,title,trashed,kind FROM pages WHERE id=?', [id]); if (!p) throw new Error(`No page with id ${id}`); if (p.trashed && !trashedOk) throw new Error('That page is in the Trash'); return p; };
  const tidy = p => ({ ...p, tags: tagsLib.parseTags(p.tags), favorite: !!p.favorite });
  const taskRow = id => { const t = one('SELECT id,title,notes,due,priority,status,repeat FROM tasks WHERE id=?', [id]); if (!t) throw new Error(`No task with id ${id}`); return t; };

  return {
    /** Every page (not daily notes), flat, with where it sits. Filter by section, tag, favorites or a parent page. */
    listPages({ section, tag, favorites, parent_id, limit = 200 } = {}) {
      const w = [live], p = [];
      if (section !== undefined) { const sid = sectionId(section); if (!sid) throw new Error(`No section called "${section}"`); w.push('section_id=?'); p.push(sid); }
      if (tag) { w.push("tags LIKE ? ESCAPE '\\'"); p.push(tagsLib.tagLike(tag)); }
      if (favorites) w.push('favorite=1');
      if (parent_id !== undefined) { w.push(parent_id === null ? 'parent_id IS NULL' : 'parent_id=?'); if (parent_id !== null) p.push(parent_id); }
      return all(`SELECT id,title,icon,parent_id,section_id,favorite,tags,updated_at FROM pages WHERE ${w.join(' AND ')} ORDER BY id LIMIT ?`, [...p, lim(limit, 200, 500)])
        .map(r => tidy({ ...r, section: r.section_id ? one('SELECT name FROM sections WHERE id=?', [r.section_id])?.name ?? null : null }));
    },
    listRecentPages(limit = 10) {
      return all(`SELECT id,title,icon,updated_at,substr(text,1,120) AS snippet FROM pages WHERE ${live} ORDER BY updated_at DESC, id DESC LIMIT ?`, [lim(limit, 10, 50)]);
    },
    listTrash() {
      return all("SELECT id,title,icon,trashed_at,parent_id FROM pages WHERE trashed=1 AND COALESCE(kind,'')='' ORDER BY trashed_at DESC").map(r => ({ ...r, deleted_for_good_after: '30 days in the Trash' }));
    },
    /** A copy of a page next to the original (links to tasks are not copied, so ticking the copy never changes the original's tasks). */
    duplicatePage(id) {
      const p = needPage(id); if (p.kind === 'daily') throw new Error('A daily note cannot be duplicated');
      const s = one('SELECT title,icon,content,text,section_id,parent_id,tags,cover FROM pages WHERE id=?', [id]);
      const content = String(s.content || '').replace(/ data-task-id="[^"]*"/g, '');
      const r = run('INSERT INTO pages(parent_id,title,icon,content,text,section_id,tags,cover) VALUES(?,?,?,?,?,?,?,?)', [s.parent_id, `${s.title || 'Untitled'} (copy)`, s.icon, content, s.text, s.section_id, s.tags, s.cover]);
      return { id: r.id, title: `${s.title || 'Untitled'} (copy)` };
    },
    /** Pages that link to this one with [[ ]]. */
    getBacklinks(id) {
      needPage(id, true);
      return all(`SELECT id,title,icon FROM pages WHERE ${live} AND id!=? AND content LIKE ?`, [id, `%data-page-link="${Number(id)}"%`]);
    },
    listTags() {
      const n = new Map();
      for (const r of all(`SELECT tags FROM pages WHERE ${live} AND tags!=''`)) for (const t of tagsLib.parseTags(r.tags)) n.set(t, (n.get(t) || 0) + 1);
      return [...n].map(([tag, pages]) => ({ tag, pages })).sort((a, b) => b.pages - a.pages || a.tag.localeCompare(b.tag));
    },
    /** Rename a tag everywhere (merging it into `to` when pages already have that one). */
    renameTag(from, to) {
      const a = tagsLib.normTag(from), b = tagsLib.normTag(to); if (!a || !b) throw new Error('Give both tag names');
      let n = 0;
      for (const r of all("SELECT id,tags FROM pages WHERE tags LIKE ? ESCAPE '\\'", [tagsLib.tagLike(a)])) {
        run('UPDATE pages SET tags=? WHERE id=?', [tagsLib.joinTags(tagsLib.parseTags(r.tags).map(t => t === a ? b : t)), r.id]); n++;
      }
      return { renamed: n, from: a, to: b };
    },
    setPageCover(id, cover) {
      const p = needPage(id); if (p.kind === 'daily') throw new Error('Daily notes have no cover');
      if (cover && !COVERS.includes(cover)) throw new Error(`cover must be one of ${COVERS.join(', ')} (or empty to remove it)`);
      run('UPDATE pages SET cover=? WHERE id=?', [cover ? 'grad:' + cover : '', id]);
      return { id, cover: cover || null };
    },

    createSection(name) {
      if (sectionId(name)) throw new Error(`There is already a section called "${String(name).trim()}"`);
      return { id: run('INSERT INTO sections(name) VALUES(?)', [String(name).trim()]).id, name: String(name).trim() };
    },
    renameSection(id, name) {
      if (!one('SELECT 1 x FROM sections WHERE id=?', [id])) throw new Error(`No section with id ${id}`);
      const other = sectionId(name); if (other && other !== id) throw new Error(`There is already a section called "${String(name).trim()}"`);
      run('UPDATE sections SET name=? WHERE id=?', [String(name).trim(), id]); return { id, name: String(name).trim() };
    },
    /** Deleting a section keeps its pages (they go back to the plain page list). */
    deleteSection(id) {
      if (!one('SELECT 1 x FROM sections WHERE id=?', [id])) throw new Error(`No section with id ${id}`);
      const moved = run('UPDATE pages SET section_id=NULL WHERE section_id=?', [id]).changes; run('DELETE FROM sections WHERE id=?', [id]);
      return { id, deleted: true, pages_kept: moved };
    },

    listTemplates() { return all('SELECT id,name,icon,created_at FROM templates ORDER BY id'); },
    createPageFromTemplate(templateId, { title, section } = {}) {
      const t = one('SELECT name,icon,content FROM templates WHERE id=?', [templateId]); if (!t) throw new Error(`No template with id ${templateId}`);
      const r = base.createPage({ title: title?.trim() || t.name, content: '', section });
      const html = String(t.content || ''); run('UPDATE pages SET icon=?, content=?, text=? WHERE id=?', [t.icon || '', html, base.stripText(html), r.id]);
      return r;
    },
    savePageAsTemplate(id, name) {
      const p = needPage(id); const s = one('SELECT title,icon,content FROM pages WHERE id=?', [id]);
      const n = String(name || s.title || 'Untitled').trim() || 'Untitled';
      return { id: run('INSERT INTO templates(name,icon,content) VALUES(?,?,?)', [n, s.icon, String(s.content || '').replace(/ data-task-id="[^"]*"/g, '')]).id, name: n, page: p.id };
    },

    getTask(id) { return taskRow(id); },
    searchTasks(query, { status = 'open', limit = 50 } = {}) {
      const w = { open: "status!='done'", done: "status='done'", all: '1=1' }[status]; if (!w) throw new Error('status must be open, done or all');
      const q = like(query);
      return all(`SELECT id,title,notes,due,priority,status,repeat FROM tasks WHERE ${w} AND (title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\') ORDER BY due IS NULL, due, id LIMIT ?`, [q, q, lim(limit)]);
    },
    /** Add several tasks at once. Each has the same fields as add_task. */
    addTasks(tasks) {
      if (!Array.isArray(tasks) || !tasks.length) throw new Error('Give at least one task');
      if (tasks.length > 50) throw new Error('At most 50 tasks at a time');
      db.exec('BEGIN'); // all or none
      try { const ids = tasks.map(t => base.addTask(t).id); db.exec('COMMIT'); return { ids }; } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    reopenTask(id) { const t = taskRow(id); if (t.status !== 'done') return { id, already: true }; run("UPDATE tasks SET status='todo' WHERE id=?", [id]); return { id, reopened: true }; },
    /** Skip one occurrence of a repeating task (for example a missed day): it goes away and the next one stays. */
    skipTask(id) {
      const t = one('SELECT * FROM tasks WHERE id=?', [id]); if (!t) throw new Error(`No task with id ${id}`);
      if (!t.repeat || !t.due) throw new Error('Only a repeating task with a date can be skipped (use delete_task or complete_task instead)');
      const anchor = t.anchor || t.due.slice(0, 10), due = nextRepeat(t.due, t.repeat, anchor);
      if (!one("SELECT id FROM tasks WHERE title=? AND due=? AND repeat=? AND status!='done'", [t.title, due, t.repeat])) run('INSERT INTO tasks(title,notes,due,priority,repeat,anchor) VALUES(?,?,?,?,?,?)', [t.title, t.notes ?? '', due, t.priority, t.repeat, anchor]);
      run('DELETE FROM tasks WHERE id=?', [id]); return { id, skipped: true, next: due };
    },

    // nudges: pop-ups at fixed times with nothing to tick off
    listNudges() { return all('SELECT id,title,icon,times,repeat,active FROM nudges ORDER BY times, id').map(n => ({ ...n, times: nudges.timesOf(n), active: !!n.active })); },
    addNudge({ title, times, repeat, icon = '' }) {
      if (!String(title ?? '').trim()) throw new Error('A nudge needs a name');
      return { id: run('INSERT INTO nudges(title,icon,times,repeat) VALUES(?,?,?,?)', [String(title).trim(), nudges.cleanIcon(icon), nudges.cleanTimes(times), nudges.cleanDays(repeat)]).id };
    },
    updateNudge(id, f = {}) {
      const n = one('SELECT * FROM nudges WHERE id=?', [id]); if (!n) throw new Error(`No nudge with id ${id}`);
      if (f.title !== undefined && !String(f.title).trim()) throw new Error('A nudge needs a name');
      run('UPDATE nudges SET title=?,icon=?,times=?,repeat=?,active=? WHERE id=?', [f.title !== undefined ? String(f.title).trim() : n.title, f.icon !== undefined ? nudges.cleanIcon(f.icon) : n.icon,
        f.times !== undefined ? nudges.cleanTimes(f.times) : n.times, f.repeat !== undefined ? nudges.cleanDays(f.repeat) : n.repeat, f.active !== undefined ? (f.active ? 1 : 0) : n.active, id]);
      return { id, updated: true };
    },
    deleteNudge(id) { if (!run('DELETE FROM nudges WHERE id=?', [id]).changes) throw new Error(`No nudge with id ${id}`); return { id, deleted: true }; },

    getEvent(id) { const e = one('SELECT id,title,start,end,all_day,repeat,until,skip,reminder,color,ext,link FROM events WHERE id=?', [id]); if (!e) throw new Error(`No event with id ${id}`); return { ...e, until: e.until || undefined, skip: undefined, removed_days: e.skip ? e.skip.split(',') : undefined, color: e.ext ? undefined : base.colorName(e.color), google: e.ext ? true : undefined, ext: undefined, link: undefined, meeting_link: e.link || undefined }; },
    searchEvents(query, limit = 50) {
      const q = like(query);
      return all("SELECT id,title,start,end,all_day,repeat,until FROM events WHERE title LIKE ? ESCAPE '\\' ORDER BY start DESC LIMIT ?", [q, lim(limit)]);
    },

    /** One day at a glance: events, tasks due (plus what is overdue when it is today), and the daily note. */
    getAgenda(day) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(String(day))) throw new Error('day must be YYYY-MM-DD');
      const today = iso(new Date());
      const note = one("SELECT id,substr(text,1,400) AS preview FROM pages WHERE kind='daily' AND day=? AND trashed=0", [day]);
      return {
        day, events: base.listEvents(day, day),
        tasks_due: all("SELECT id,title,due,priority,status,repeat FROM tasks WHERE status!='done' AND substr(due,1,10)=? ORDER BY due, id", [day]),
        overdue: day === today ? all("SELECT id,title,due,priority,repeat FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<? ORDER BY due, id", [today]) : undefined,
        daily_note: note ? { id: note.id, preview: note.preview } : null,
      };
    },
    /** Numbers for a quick summary of the whole app. */
    getOverview() {
      const today = iso(new Date()), n = (sql, p = []) => Number(one(sql, p).n);
      return {
        today, pages: n(`SELECT COUNT(*) n FROM pages WHERE ${live}`), trashed_pages: n("SELECT COUNT(*) n FROM pages WHERE trashed=1"), sections: n('SELECT COUNT(*) n FROM sections'),
        open_tasks: n("SELECT COUNT(*) n FROM tasks WHERE status!='done'"), due_today: n("SELECT COUNT(*) n FROM tasks WHERE status!='done' AND substr(due,1,10)=?", [today]),
        overdue: n("SELECT COUNT(*) n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [today]), done_tasks: n("SELECT COUNT(*) n FROM tasks WHERE status='done'"),
        events_today: base.listEvents(today, today).length, templates: n('SELECT COUNT(*) n FROM templates'), tags: this.listTags().length,
      };
    },
  };
}
module.exports = { create, COVERS };
