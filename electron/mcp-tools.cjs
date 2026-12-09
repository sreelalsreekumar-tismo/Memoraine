/** The operations the Memoraine MCP server offers. Plain functions over a node:sqlite database, so they can be tested without MCP. */
const { iso } = require('./dates.cjs');

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const stripTags = h => h.replace(/<\/(p|h[1-6]|div)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();

/** Plain text or light Markdown (# headings, - bullets, blank-line paragraphs) -> the editor's HTML. */
function toHtml(md) {
  const out = []; let list = [];
  const flush = () => { if (list.length) { out.push('<ul>' + list.map(i => `<li><p>${esc(i)}</p></li>`).join('') + '</ul>'); list = []; } };
  for (const raw of String(md).replace(/\r\n/g, '\n').split('\n')) {
    const line = raw.trimEnd(), h = /^(#{1,3})\s+(.*)$/.exec(line), b = /^\s*[-*]\s+(.*)$/.exec(line);
    if (b) { list.push(b[1]); continue; }
    flush();
    if (h) out.push(`<h${h[1].length}>${esc(h[2])}</h${h[1].length}>`);
    else if (line.trim()) out.push(`<p>${esc(line)}</p>`);
  }
  flush();
  return out.join('');
}

function addMonths(d, n, day = d.getDate()) { // month-end safe: Jan 31 + 1 month is Feb 28, not Mar 3. `day` is the day the series started on, so it returns to the 31st afterwards.
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
}
const nextRepeat = (date, repeat, anchor) => {
  const d = new Date(date.slice(0, 10) + 'T00:00:00'), day = anchor && /^\d{4}-\d{2}-\d{2}/.test(anchor) ? +anchor.slice(8, 10) : d.getDate();
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') addMonths(d, 1, day);
  else if (repeat === 'yearly') addMonths(d, 12, day);
  return iso(d) + date.slice(10);
};
const dimOf = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
/** The last day an event covers: an end at exactly 00:00 belongs to the day before. */
const lastDay = (e) => { const d = e.end.slice(0, 10); if (e.end.slice(11, 16) !== '00:00') return d; const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - 1); return iso(x); };
const occurs = (e, d) => {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00'), k = iso(d);
  if (e.start.slice(0, 10) === k) return true;
  if (!e.repeat && e.end && !e.all_day && e.end.length >= 10 && k > e.start.slice(0, 10) && k <= lastDay(e)) return true; // multi-day event
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  const day = Math.min(s.getDate(), dimOf(d)); // a 31st event lands on the last day of shorter months
  if (e.repeat === 'monthly') return d.getDate() === day;
  if (e.repeat === 'yearly') return d.getDate() === day && d.getMonth() === s.getMonth();
  return false;
};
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
const checkRepeat = r => { if (r && !['daily', 'weekly', 'monthly', 'yearly'].includes(r)) throw new Error('repeat must be daily, weekly, monthly or yearly'); return r || ''; };

function create(db) {
  const all = (sql, p = []) => db.prepare(sql).all(...p);
  const one = (sql, p = []) => db.prepare(sql).get(...p);
  const run = (sql, p = []) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; };
  const sectionName = id => (id ? one('SELECT name FROM sections WHERE id=?', [id])?.name ?? null : null);
  const live = "trashed=0 AND COALESCE(kind,'')=''";

  function appendHtml(id, html, text) {
    const p = one('SELECT content,text FROM pages WHERE id=?', [id]);
    run("UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?", [(p.content || '') + html, ((p.text || '') + ' ' + text).trim(), id]);
  }

  return {
    listSections: () => all('SELECT s.id,s.name,(SELECT COUNT(*) FROM pages p WHERE p.section_id=s.id AND p.trashed=0 AND p.parent_id IS NULL) AS pages FROM sections s ORDER BY s.id'),

    searchPages(query, limit = 20) {
      const q = `%${String(query).replace(/[%_\\]/g, m => '\\' + m)}%`;
      return all(`SELECT id,title,section_id,updated_at,substr(text,1,160) AS snippet FROM pages WHERE ${live} AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\') ORDER BY updated_at DESC LIMIT ?`, [q, q, Math.min(Math.max(limit, 1), 100)])
        .map(p => ({ ...p, section: sectionName(p.section_id) }));
    },

    getPage(id) {
      const p = one("SELECT id,title,content,text,section_id,parent_id,updated_at,trashed,kind,day FROM pages WHERE id=?", [id]);
      if (!p) throw new Error(`No page with id ${id}`);
      return { id: p.id, title: p.title || (p.day ? `Daily note ${p.day}` : 'Untitled'), section: sectionName(p.section_id), parent_id: p.parent_id, updated_at: p.updated_at, trashed: !!p.trashed, text: stripTags(p.content || '') };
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
      let next = null;
      if (t.repeat && t.due) {
        const anchor = t.anchor || t.due.slice(0, 10), due = nextRepeat(t.due, t.repeat, anchor);
        const dup = one("SELECT id FROM tasks WHERE title=? AND due=? AND repeat=? AND status!='done'", [t.title, due, t.repeat]);
        next = dup ? dup.id : run('INSERT INTO tasks(title,notes,due,priority,repeat,anchor) VALUES(?,?,?,?,?,?)', [t.title, t.notes ?? '', due, t.priority, t.repeat, anchor]).id;
      }
      return { id, done: true, next_task_id: next };
    },

    listEvents(from, to) {
      checkDay(from); checkDay(to);
      const a = new Date(from + 'T00:00:00'), b = new Date(to + 'T00:00:00');
      if (b < a) throw new Error('"to" is before "from"');
      if ((b - a) / 864e5 > 366) throw new Error('Ask for at most a year at a time');
      // only events that can touch the range: repeating ones that started by the last day, single ones inside it
      const evs = all("SELECT id,title,start,end,all_day,repeat,reminder,ext FROM events WHERE substr(start,1,10)<=? AND (repeat!='' OR substr(start,1,10)>=?)", [to, from]), out = [];
      for (let d = new Date(a); d <= b; d.setDate(d.getDate() + 1))
        for (const e of evs) if (occurs(e, d)) out.push({ date: iso(d), time: e.all_day ? 'all day' : e.start.slice(11, 16), title: e.title, id: e.id, repeat: e.repeat || undefined, google: e.ext === 'ics' || undefined });
      return out.sort((x, y) => (x.date + (x.time === 'all day' ? '' : x.time)).localeCompare(y.date + (y.time === 'all day' ? '' : y.time)));
    },

    addEvent({ title, start, end, all_day = false, repeat = '', reminder = 10 }) {
      if (!title?.trim()) throw new Error('An event needs a title');
      checkWhen(start, 'start');
      if (!all_day && start.length === 10) start += 'T09:00';
      if (all_day) start = start.slice(0, 10);
      if (end) { checkWhen(end, 'end', { time: 'required' }); if (!all_day && end < start) throw new Error('end is before start'); }
      if (![-1, 0, 5, 10, 15, 30, 60].includes(reminder)) throw new Error('reminder must be -1 (none), 0, 5, 10, 15, 30 or 60 minutes');
      return { id: run('INSERT INTO events(title,start,end,all_day,reminder,repeat) VALUES(?,?,?,?,?,?)', [title.trim(), start, all_day ? null : end ?? null, all_day ? 1 : 0, reminder, checkRepeat(repeat)]).id };
    },
  };
}
module.exports = { create, toHtml, stripTags };
