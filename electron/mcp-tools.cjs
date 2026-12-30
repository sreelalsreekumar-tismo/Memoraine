/** The operations the Memoraine MCP server offers. Plain functions over a node:sqlite database, so they can be tested without MCP. */
const { iso } = require('./dates.cjs');

const dbs = require('./databases.cjs');
/** The text of a page's HTML. A database counts as text too, one line for each row, so it can be read and searched. */
const stripTags = h => withDatabases(h).replace(/<\/(p|h[1-6]|div|tr)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

function withDatabases(h) {
  let out = h; for (const x of dbs.findAll(h).reverse()) out = out.slice(0, x.start) + `<p>${dbs.toText(x.data).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</p>` + out.slice(x.end);
  return out;
}

const { toHtml } = require('./markdown.cjs');
const { htmlToMd } = require('./backup-core.cjs');
const edit = require('./html-edit.cjs');
const blocks = require('./blocks.cjs');
const tagsLib = require('./tags.cjs');

const { nextRepeat, normRepeat, occurs, hasDays, queueNext } = require('./repeat.cjs');
const utc = v => Date.parse(v.slice(0, 16) + ':00Z');
const realDay = d => { const [y, m, dd] = d.split('-').map(Number), t = new Date(Date.UTC(y, m - 1, dd)); return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === dd; };
const checkDay = d => { if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d) || !realDay(d)) throw new Error(`Date must be YYYY-MM-DD, got "${d}"`); return d; };
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/, DT_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
/** A real calendar date and, when given, a real time of day. Accepts YYYY-MM-DD or YYYY-MM-DDTHH:MM (time required when asked). */
function checkWhen(v, name, { time = 'optional' } = {}) {
  const hasTime = DT_RE.test(v);
  if (!(DATE_RE.test(v) || hasTime) || (time === 'required' && !hasTime)) throw new Error(`${name} must be ${time === 'required' ? 'YYYY-MM-DDTHH:MM' : 'YYYY-MM-DD or YYYY-MM-DDTHH:MM'}, got "${v}"`);
  const [y, m, d] = v.slice(0, 10).split('-').map(Number), dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) throw new Error(`${name} is not a real date: "${v}"`);
  if (hasTime && (+v.slice(11, 13) > 23 || +v.slice(14, 16) > 59)) throw new Error(`${name} has an invalid time: "${v}"`);
  return v;
}
/** The last day of a repeating event: a date not before its start, or '' for no end. */
function checkUntil(until, start, repeat) {
  if (!until) return '';
  if (!repeat) throw new Error('until needs a repeating event: set repeat as well');
  if (checkDay(until) < start.slice(0, 10)) throw new Error('until is before start');
  return until;
}
/** The colours the event window offers. */
const COLORS = { standard: '#2383e2', red: '#e03e3e', blue: '#3f7fc4', orange: '#d9730d', purple: '#9065b0', brown: '#64473a' };
const checkColor = c => { const hex = COLORS[String(c).toLowerCase()] ?? Object.values(COLORS).find(x => x === c); if (!hex) throw new Error(`color must be ${Object.keys(COLORS).join(', ')}`); return hex; };
const colorName = hex => Object.keys(COLORS).find(k => COLORS[k] === hex) ?? (hex || 'standard');
const checkRepeat = r => { const n = normRepeat(r); if (n === null) throw new Error("repeat must be daily, weekly, monthly, yearly, weekdays, weekends or days:1,3,5 (0 = Sunday ... 6 = Saturday)"); return n; };

/** settingsFile: the app's settings.json, for the two settings tools. */
function create(db, { settingsFile } = {}) {
  const all = (sql, p = []) => db.prepare(sql).all(...p);
  const one = (sql, p = []) => db.prepare(sql).get(...p);
  const run = (sql, p = []) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };
  const sectionName = id => (id ? one('SELECT name FROM sections WHERE id=?', [id])?.name ?? null : null);
  const live = "trashed=0 AND COALESCE(kind,'')=''";

  function appendHtml(id, html, text) {
    const p = one('SELECT content,text FROM pages WHERE id=?', [id]);
    run("UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", [(p.content || '') + html, ((p.text || '') + ' ' + text).trim(), id]);
  }

  const core = {
    listSections: () => all('SELECT s.id,s.name,(SELECT COUNT(*) FROM pages p WHERE p.section_id=s.id AND p.trashed=0 AND p.parent_id IS NULL) AS pages FROM sections s ORDER BY s.id'),

    searchPages(query, limit = 20) {
      if (/^#\S/.test(String(query))) { // #tag lists the pages with that tag
        return all(`SELECT id,title,section_id,tags,updated_at,substr(text,1,160) AS snippet FROM pages WHERE ${live} AND tags LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT ?`, [tagsLib.tagLike(query.slice(1)), Math.min(Math.max(limit, 1), 100)])
          .map(p => ({ ...p, tags: tagsLib.parseTags(p.tags), section: sectionName(p.section_id) }));
      }
      const q = `%${String(query).replace(/[%_\\]/g, m => '\\' + m)}%`;
      return all(`SELECT id,title,section_id,updated_at,substr(text,1,160) AS snippet FROM pages WHERE ${live} AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT ?`, [q, q, Math.min(Math.max(limit, 1), 100)])
        .map(p => ({ ...p, section: sectionName(p.section_id) }));
    },

    getPage(id) { // (see getPageContent for the raw HTML)
      const p = one("SELECT id,title,icon,favorite,content,text,section_id,parent_id,updated_at,trashed,kind,day,tags FROM pages WHERE id=?", [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      return { id: p.id, title: p.title || (p.day ? `Daily note ${p.day}` : 'Untitled'), icon: p.icon || '', favorite: !!p.favorite, section: sectionName(p.section_id), parent_id: p.parent_id, tags: tagsLib.parseTags(p.tags), updated_at: p.updated_at, trashed: !!p.trashed, text: stripTags(p.content || '') };
    },

    createPage({ title, content = '', section, parent_id }) {
      let sid = null;
      if (section !== undefined && !section.trim()) throw new Error('section cannot be blank');
      if (section && parent_id == null) { // a subpage lives under its parent, so no section is created for it
        sid = one('SELECT id FROM sections WHERE lower(name)=lower(?)', [section.trim()])?.id ?? run('INSERT INTO sections(name) VALUES(?)', [section.trim()]).id;
      }
      if (parent_id != null && !one('SELECT 1 x FROM pages WHERE id=? AND trashed=0', [parent_id])) throw new Error(`No page with id ${parent_id}`);
      const html = toHtml(content);
      const r = run('INSERT INTO pages(parent_id,title,content,text,section_id) VALUES(?,?,?,?,?)', [parent_id ?? null, title.trim(), html, stripTags(html), parent_id != null ? null : sid]);
      return { id: r.id, title: title.trim(), section: parent_id != null ? null : sectionName(sid) };
    },

    appendToPage(id, content) {
      const p = one('SELECT trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.trashed) throw new Error('That page is in the Trash');
      const html = toHtml(content); appendHtml(id, html, stripTags(html));
      return { id, appended: true };
    },

    /** Read a page. format "html" returns the editor's own HTML (toggles, tables, task lists...), which is what the edit tools work on; "markdown" keeps headings, lists and tables readable. */
    getPageContent(id, format = 'text') {
      const p = one('SELECT content FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (format === 'markdown') return { id, format, content: htmlToMd(p.content || '') };
      return format === 'html' ? { id, format: 'html', content: p.content || '' } : { id, format: 'text', content: stripTags(p.content || '') };
    },

    /** Replace the whole body of a page. content is Markdown (default) or the editor's HTML. */
    replacePageContent(id, content, format = 'markdown') {
      const p = one('SELECT trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.trashed) throw new Error('That page is in the Trash');
      if (!['markdown', 'html'].includes(format)) throw new Error('format must be markdown or html');
      const html = format === 'html' ? String(content) : toHtml(content);
      run('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [html, stripTags(html), id]);
      return { id, replaced: true };
    },

    /** Change existing text: replace `find` with `replacement` (first match, or all). Text only, never the page structure. */
    editPageText(id, find, replacement, all = false) {
      const p = one('SELECT content,trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.trashed) throw new Error('That page is in the Trash');
      const r = edit.replaceText(p.content || '', find, replacement, all);
      if (!r.count) throw new Error(`"${find}" was not found on the page (it must sit inside one paragraph, heading or list item)`);
      run('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [r.html, stripTags(r.html), id]);
      return { id, replaced: r.count };
    },

    /** Add Markdown at the start or end, after a block whose text matches (`after`), or inside a toggle whose heading matches (`toggle`). */
    insertIntoPage(id, content, { position = 'end', after, toggle } = {}) {
      const p = one('SELECT content,trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.trashed) throw new Error('That page is in the Trash');
      const html = toHtml(content), cur = p.content || '';
      let next;
      if (toggle) next = edit.insertIntoToggle(cur, toggle, html);
      else if (after) next = edit.insertAfterBlock(cur, after, html);
      else if (position === 'start') next = html + cur;
      else if (position === 'end') next = cur + html;
      else throw new Error('position must be start or end');
      run('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [next, stripTags(next), id]);
      return { id, inserted: true };
    },

    /** The page as blocks: id, type (heading, paragraph, list, list_item, toggle, table...), text and children. Ids are positions, so read them again after every change. */
    getPageBlocks(id) {
      const p = one('SELECT content FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      return { id, blocks: blocks.describe(p.content || '') };
    },

    /** Run a block edit on a page's HTML. Nothing is written if the edit throws, so a bad id changes nothing. */
    _editBlocks(id, fn) {
      const p = one('SELECT content,trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.trashed) throw new Error('That page is in the Trash');
      const r = fn(p.content || ''), html = typeof r === 'string' ? r : r.html;
      run('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [html, stripTags(html), id]);
      return r;
    },
    insertBlocks(id, block, content, opts = {}) { this._editBlocks(id, h => blocks.insertBlocks(h, block, content, opts)); return { id, inserted: true }; },
    updateBlock(id, block, text, expect) { this._editBlocks(id, h => blocks.updateBlock(h, block, text, expect)); return { id, block, updated: true }; },
    moveBlocks(id, ids, to, opts = {}) { this._editBlocks(id, h => blocks.moveBlocks(h, ids, to, opts)); return { id, moved: ids.length, note: 'Block ids have changed; read them again with get_page_blocks' }; },
    /** Removes a block and returns its HTML; put it back with insert_blocks (format "html") to undo. */
    deleteBlock(id, block, expect) {
      const r = this._editBlocks(id, h => blocks.deleteBlock(h, block, expect));
      return { id, deleted: block, type: r.type, text: r.text, undo_html: r.removed, undo: 'insert_blocks with format "html" and this undo_html puts it back' };
    },

    /** Rename, re-icon, favorite, file in a section (name, or null for none) or move under another page (parent_id, or null for top level). */
    updatePage(id, { title, icon, favorite, section, parent_id, tags } = {}) {
      const p = one('SELECT id,kind FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (title !== undefined) { if (p.kind === 'daily') throw new Error('A daily note keeps its date as its title'); if (!String(title).trim()) throw new Error('A page needs a title'); run('UPDATE pages SET title=?, updated_at=CURRENT_TIMESTAMP WHERE id=?', [String(title).trim(), id]); }
      if (icon !== undefined) run('UPDATE pages SET icon=? WHERE id=?', [String(icon), id]);
      if (tags !== undefined) { if (!Array.isArray(tags)) throw new Error('tags must be a list of words'); run('UPDATE pages SET tags=? WHERE id=?', [tagsLib.joinTags(tags), id]); }
      if (favorite !== undefined) run('UPDATE pages SET favorite=? WHERE id=?', [favorite ? 1 : 0, id]);
      if (parent_id !== undefined) {
        if (p.kind === 'daily') throw new Error('A daily note cannot be moved');
        if (parent_id !== null) {
          if (!one('SELECT 1 x FROM pages WHERE id=? AND trashed=0', [parent_id])) throw new Error(`No page with id ${parent_id}`);
          const inside = one('WITH RECURSIVE d(id) AS (SELECT ? UNION ALL SELECT p.id FROM pages p JOIN d ON p.parent_id=d.id) SELECT 1 x FROM d WHERE id=?', [id, parent_id]);
          if (inside) throw new Error('A page cannot be moved into itself or one of its own subpages');
        }
        run('UPDATE pages SET parent_id=?, section_id=NULL WHERE id=?', [parent_id, id]);
      }
      if (section !== undefined) {
        if (section === null) run('UPDATE pages SET section_id=NULL WHERE id=?', [id]);
        else {
          if (!String(section).trim()) throw new Error('section cannot be blank');
          const sid = one('SELECT id FROM sections WHERE lower(name)=lower(?)', [String(section).trim()])?.id ?? run('INSERT INTO sections(name) VALUES(?)', [String(section).trim()]).id;
          run('UPDATE pages SET parent_id=NULL, section_id=? WHERE id=?', [sid, id]); // a page in a section is a top-level page
        }
      }
      return { id, updated: true };
    },

    /** Move a page (with its subpages) to the Trash. It stays there for 30 days and can be restored. */
    trashPage(id) {
      const p = one('SELECT trashed,kind FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (p.kind === 'daily') throw new Error('Daily notes are not moved to the Trash');
      if (p.trashed) return { id, already: true };
      run('WITH RECURSIVE d(id) AS (SELECT ? UNION ALL SELECT p.id FROM pages p JOIN d ON p.parent_id=d.id) UPDATE pages SET trashed_at=CURRENT_TIMESTAMP, trashed=CASE WHEN id=? THEN 1 ELSE 2 END WHERE id IN (SELECT id FROM d) AND (id=? OR trashed=0)', [id, id, id]);
      return { id, trashed: true, restorable_for_days: 30 };
    },

    restorePage(id) {
      const p = one('SELECT trashed FROM pages WHERE id=?', [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      if (!p.trashed) return { id, already: true };
      run('UPDATE pages SET parent_id=NULL WHERE id=? AND parent_id IN (SELECT id FROM pages WHERE trashed>0)', [id]);
      run('WITH RECURSIVE d(id) AS (SELECT ? UNION ALL SELECT p.id FROM pages p JOIN d ON p.parent_id=d.id) UPDATE pages SET trashed=0, trashed_at=NULL WHERE id IN (SELECT id FROM d) AND (id=? OR trashed=2)', [id, id]);
      return { id, restored: true };
    },

    getDailyNote(day) {
      checkDay(day);
      const p = one("SELECT id FROM pages WHERE kind='daily' AND day=?", [day]);
      return p ? { day, exists: true, ...this.getPage(p.id) } : { day, exists: false, text: '' };
    },

    appendDailyNote(day, content) {
      checkDay(day);
      let p = one("SELECT id FROM pages WHERE kind='daily' AND day=?", [day]);
      if (!p) p = { id: run("INSERT INTO pages(title,kind,day) VALUES(?,'daily',?)", [day, day]).id };
      const html = toHtml(content); appendHtml(p.id, html, stripTags(html));
      return { day, id: p.id, appended: true };
    },

    listTasks({ filter = 'open', limit = 50 } = {}) {
      const today = iso(new Date());
      const where = { open: "status!='done'", today: `status!='done' AND substr(due,1,10)=?`, overdue: `status!='done' AND due IS NOT NULL AND substr(due,1,10)<?`, done: "status='done'", all: '1=1' }[filter];
      if (!where) throw new Error('filter must be open, today, overdue, done or all');
      return all(`SELECT id,title,due,priority,status,repeat,notes FROM tasks WHERE ${where} ORDER BY due IS NULL, due, id LIMIT ?`, (filter === 'today' || filter === 'overdue' ? [today] : []).concat([Math.min(Math.max(limit, 1), 200)]));
    },

    addTask({ title, due, priority = 0, repeat = '', notes = '' }) {
      if (!title?.trim()) throw new Error('A task needs a title');
      if (due) checkWhen(due, 'due');
      if (priority < 0 || priority > 3) throw new Error('priority must be 0 to 3');
      return { id: run('INSERT INTO tasks(title,due,priority,repeat,notes) VALUES(?,?,?,?,?)', [title.trim(), due ?? null, priority, checkRepeat(repeat), notes]).id };
    },

    /** Same rule as the app: finishing a repeating task creates the next one. */
    completeTask(id) {
      const t = one('SELECT * FROM tasks WHERE id=?', [id]);
      if (!t) throw new Error(`No task with id ${id}`);
      if (t.status === 'done') return { id, already: true };
      run("UPDATE tasks SET status='done' WHERE id=?", [id]);
      const next = t.repeat && t.due ? queueNext(db, t).id : null;
      return { id, done: true, next_task_id: next };
    },

    /** Change a task. due: YYYY-MM-DD[THH:MM] or null to clear. status: todo, doing or done (done behaves like ticking it, so a repeating task queues its next copy). */
    updateTask(id, f = {}) {
      const t = one('SELECT * FROM tasks WHERE id=?', [id]);
      if (!t) throw new Error(`No task with id ${id}`);
      const set = {};
      if (f.title !== undefined) { if (!String(f.title).trim()) throw new Error('A task needs a title'); set.title = String(f.title).trim(); }
      if (f.notes !== undefined) set.notes = String(f.notes);
      if (f.due !== undefined) set.due = f.due === null || f.due === '' ? null : checkWhen(f.due, 'due');
      if (f.priority !== undefined) { if (!Number.isInteger(f.priority) || f.priority < 0 || f.priority > 3) throw new Error('priority must be 0 to 3'); set.priority = f.priority; }
      if (f.repeat !== undefined) set.repeat = checkRepeat(f.repeat);
      if (f.status !== undefined && !['todo', 'doing', 'done'].includes(f.status)) throw new Error('status must be todo, doing or done');
      if ((set.due !== undefined && set.due !== t.due) || (set.repeat !== undefined && set.repeat !== t.repeat)) set.anchor = ''; // a new date or repeat starts a new series
      const finish = f.status === 'done' && t.status !== 'done';
      if (f.status && !finish) set.status = f.status;
      const keys = Object.keys(set);
      if (keys.length) run(`UPDATE tasks SET ${keys.map(k => k + '=?').join(', ')} WHERE id=?`, [...keys.map(k => set[k]), id]);
      const done = finish ? this.completeTask(id) : null;
      return { id, updated: true, ...(done?.next_task_id ? { next_task_id: done.next_task_id } : {}) };
    },

    deleteTask(id) {
      if (!one('SELECT 1 x FROM tasks WHERE id=?', [id])) throw new Error(`No task with id ${id}`);
      run('DELETE FROM tasks WHERE id=?', [id]);
      return { id, deleted: true };
    },

    /** Change an event of your own (Google events are read-only). */
    updateEvent(id, f = {}) {
      const e = one('SELECT * FROM events WHERE id=?', [id]);
      if (!e) throw new Error(`No event with id ${id}`);
      if (e.ext) throw new Error('That event comes from Google Calendar; change it there');
      const allDay = f.all_day !== undefined ? !!f.all_day : !!e.all_day;
      let start = f.start !== undefined ? checkWhen(f.start, 'start') : e.start, end = f.end !== undefined ? f.end : e.end;
      if (!allDay && start.length === 10) start += 'T09:00';
      if (f.start !== undefined && f.end === undefined && end && !allDay && e.start.length > 10) end = new Date(utc(end) + utc(start) - utc(e.start)).toISOString().slice(0, 16); // only the start moves: the event keeps its length
      if (allDay) { start = start.slice(0, 10); end = null; }
      else if (end) { checkWhen(end, 'end', { time: 'required' }); if (end < start) throw new Error('end is before start'); }
      if (f.title !== undefined && !String(f.title).trim()) throw new Error('An event needs a title');
      const reminder = f.reminder !== undefined ? f.reminder : e.reminder;
      if (![-1, 0, 5, 10, 15, 30, 60].includes(reminder)) throw new Error('reminder must be -1 (none), 0, 5, 10, 15, 30 or 60 minutes');
      const repeat = f.repeat !== undefined ? checkRepeat(f.repeat) : e.repeat, until = f.until !== undefined ? checkUntil(f.until, start, repeat) : repeat ? checkUntil(e.until, start, repeat) : '';
      if (!hasDays({ ...e, start, end, repeat, until })) throw new Error('No day would be left: every day up to that end date was removed. Choose a later end date or put a day back with skip_event_day');
      run('UPDATE events SET title=?,start=?,end=?,all_day=?,reminder=?,repeat=?,until=?,skip=?,color=? WHERE id=?',
        [f.title !== undefined ? String(f.title).trim() : e.title, start, end ?? null, allDay ? 1 : 0, reminder, repeat, until, repeat ? e.skip : '', f.color !== undefined ? checkColor(f.color) : e.color, id]);
      return { id, updated: true };
    },

    /** Remove one day of a repeating event, or put a removed day back; the other days stay. */
    skipEventDay(id, day, restore = false) {
      const e = one('SELECT * FROM events WHERE id=?', [id]);
      if (!e) throw new Error(`No event with id ${id}`);
      if (e.ext) throw new Error('That event comes from Google Calendar; change it there');
      if (!e.repeat) throw new Error('That event does not repeat; use delete_event to remove it');
      checkDay(day);
      const skip = new Set((e.skip || '').split(',').filter(Boolean));
      if (restore ? !skip.has(day) : !occurs(e, new Date(day + 'T00:00:00'))) throw new Error(restore ? `${day} was not removed from that event` : `That event does not happen on ${day}`);
      restore ? skip.delete(day) : skip.add(day);
      const list = [...skip].sort().join(',');
      if (!hasDays({ ...e, skip: list })) throw new Error(`${day} is the only day left of that event; use delete_event to remove it`);
      run('UPDATE events SET skip=? WHERE id=?', [list, id]);
      return { id, day, [restore ? 'restored' : 'removed']: true };
    },

    deleteEvent(id) {
      const e = one('SELECT ext FROM events WHERE id=?', [id]);
      if (!e) throw new Error(`No event with id ${id}`);
      if (e.ext) throw new Error('That event comes from Google Calendar; delete it there');
      run('DELETE FROM events WHERE id=?', [id]);
      return { id, deleted: true };
    },

    listEvents(from, to) {
      checkDay(from); checkDay(to);
      const a = new Date(from + 'T00:00:00'), b = new Date(to + 'T00:00:00');
      if (b < a) throw new Error('"to" is before "from"');
      if ((b - a) / 864e5 > 366) throw new Error('Ask for at most a year at a time');
      // only events that can touch the range: repeating ones that started by the last day, single ones that start or are still going on in it
      const evs = all("SELECT id,title,start,end,all_day,repeat,until,skip,reminder,ext,link FROM events WHERE substr(start,1,10)<=? AND (repeat!='' OR substr(start,1,10)>=? OR substr(end,1,10)>=?)", [to, from, from]), out = [];
      for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1))
        for (const e of evs) if (occurs(e, d)) out.push({ date: iso(d), time: e.all_day ? 'all day' : !e.repeat && e.start.slice(0, 10) < iso(d) ? 'ongoing' : e.start.slice(11, 16), title: e.title, id: e.id, repeat: e.repeat || undefined, google: e.ext === 'ics' || undefined, meeting_link: e.link || undefined });
      return out.sort((x, y) => (x.date + (/^\d/.test(x.time) ? x.time : '')).localeCompare(y.date + (/^\d/.test(y.time) ? y.time : '')));
    },

    addEvent({ title, start, end, all_day = false, repeat = '', until = '', reminder = 10, color = 'standard' }) {
      if (!title?.trim()) throw new Error('An event needs a title');
      checkWhen(start, 'start');
      if (!all_day && start.length === 10) start += 'T09:00';
      if (all_day) start = start.slice(0, 10);
      if (end) { checkWhen(end, 'end', { time: 'required' }); if (!all_day && end < start) throw new Error('end is before start'); }
      if (![-1, 0, 5, 10, 15, 30, 60].includes(reminder)) throw new Error('reminder must be -1 (none), 0, 5, 10, 15, 30 or 60 minutes');
      const rep = checkRepeat(repeat);
      return { id: run('INSERT INTO events(title,start,end,all_day,reminder,repeat,until,color) VALUES(?,?,?,?,?,?,?,?)', [title.trim(), start, all_day ? null : end ?? null, all_day ? 1 : 0, reminder, rep, checkUntil(until, start, rep), checkColor(color)]).id };
    },
  };
  // more tools live in their own files: browsing, tags, sections, templates, lookups, overviews; and what is inside a page, daily notes, settings
  return Object.assign(core, require('./mcp-extra.cjs').create(db, { ...core, stripText: stripTags, colorName }), require('./mcp-content.cjs').create(db, core, { settingsFile }));
}
module.exports = { create, toHtml, stripTags, COLORS };
