// Tools for Claude about what is inside a page: databases, pictures, to-do ticks, single blocks, daily notes; and the reminder settings.
const fs = require('fs'), path = require('path');
const blocks = require('./blocks.cjs'), dbs = require('./databases.cjs'), settings = require('./settings.cjs');

const MAX_PICTURE = 6 * 1024 * 1024; // as the app: the size of the picture once it is inside the page
/** The kind of picture a file is, by its first bytes and not by its name; '' when it is not one the app shows. */
function pictureType(b) {
  if (b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (/^GIF8[79]a/.test(b.subarray(0, 6).toString('latin1'))) return 'image/gif';
  return b.subarray(0, 4).toString('latin1') === 'RIFF' && b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'image/webp' : '';
}
/** A picture file on this computer as a data: address. */
function pictureUrl(file) {
  if (!path.isAbsolute(String(file))) throw new Error('Give the full path of the picture');
  let size; try { const s = fs.statSync(file); if (!s.isFile()) throw 0; size = s.size; } catch { throw new Error(`There is no file at ${file}`); }
  if (size * 4 / 3 > MAX_PICTURE) throw new Error('That picture is too large (at most about 4.5 MB). Make it smaller first');
  const b = fs.readFileSync(file), type = pictureType(b); if (!type) throw new Error('That file is not a PNG, JPEG, GIF or WebP picture');
  return `data:${type};base64,${b.toString('base64')}`;
}

const GUIDE = `Pages take Markdown, or the editor's HTML (format "html") for what Markdown cannot say.

MARKDOWN
# to ###### headings, **bold**, *italic*, ~~strike~~, ==highlight==, \`code\`, [words](https://...), - bullets, 1. numbers, - [ ] to-dos, nested lists by indentation,
\`\`\` code blocks, --- divider, | tables | with a |---| line under the header.
> Heading            a toggle; the lines under it that start with two spaces are inside it.

HTML (escape & < > and quotes in text)
Callout             <div data-callout="info"><p>Text</p></div>     kinds: info, warning, success, danger
Quote               <blockquote><p>Text</p></blockquote>
Toggle              <div data-toggle="" data-open="true"><p>Heading</p><p>Inside</p></div>
Link to a page      <p>See <span data-page-link="PAGE_ID" data-title="Page name">Page name</span></p>
Date in the text    <p>Due <span data-date="2026-12-31">Dec 31</span></p>
To-do that is a task   <ul data-type="taskList"><li data-checked="false" data-type="taskItem" data-task-id="TASK_ID"><label><input type="checkbox"><span></span></label><div><p>Text</p></div></li></ul>
                    (make the task with add_task first; ticking one ticks the other)
Picture on the web  <img src="https://..." alt="...">      a file on this computer: use add_image
Underline           <u>text</u>
Table               <table><tbody><tr><th><p>Head</p></th></tr><tr><td><p>Cell</p></td></tr></tbody></table>
Database            use add_database, get_databases and update_database, never the HTML

To change one table, callout or other block: get_page_blocks for its id, get_block for its HTML, then replace_block.`;

function create(db, base, { settingsFile } = {}) {
  const all = (sql, p = []) => db.prepare(sql).all(...p), one = (sql, p = []) => db.prepare(sql).get(...p);
  const content = id => { const p = one('SELECT content FROM pages WHERE id=?', [id]); if (!p) throw new Error(`No page with id ${id}`); return p.content || ''; };
  /** Put new HTML at the end of the page, or before / after / inside a block. */
  const put = (id, html, { block, where = 'after' } = {}) => base._editBlocks(id, h => (block === undefined ? h + html : blocks.insertBlocks(h, block, html, { where, format: 'html' })));
  const needSettings = () => { if (!settingsFile) throw new Error('The settings of the app cannot be reached from here'); return settingsFile; };
  const settingsOut = s => ({ popups: s.popups, minutes_before_task: s.taskLead, time_for_tasks_without_time: s.taskDayTime, morning_brief: s.dailyBrief, morning_brief_time: s.briefTime });

  return {
    getFormatGuide: () => GUIDE,
    getBlock(id, block) { const h = content(id), { node } = blocks.find(h, block); return { id, block, html: h.slice(node.start, node.end) }; },
    /** Put something else in the place of one block. Returns what was there, so it can be put back. */
    replaceBlock(id, block, text, { format = 'markdown', expect } = {}) { const r = base._editBlocks(id, h => blocks.replaceBlock(h, block, text, { format, expect })); return { id, block, replaced: true, undo_html: r.removed }; },
    /** Tick a to-do or fold a toggle. A to-do that is also a task takes the task along, as in the app. */
    setBlockState(id, block, { checked, open } = {}) {
      if (checked === undefined && open === undefined) throw new Error('Give checked (for a to-do) or open (for a toggle)');
      const r = base._editBlocks(id, h => blocks.setState(h, block, { checked, open })), out = { id, block, updated: true };
      const t = r.taskId && one('SELECT id,status FROM tasks WHERE id=?', [r.taskId]);
      if (t && checked !== undefined && (t.status === 'done') !== checked) { out.task_id = t.id; const next = checked ? base.completeTask(t.id).next_task_id : (db.prepare("UPDATE tasks SET status='todo' WHERE id=?").run(t.id), null); if (next) out.next_task_id = next; }
      return out;
    },

    getDatabases(id) { return { id, databases: dbs.findAll(content(id)).map((x, database) => ({ database, ...dbs.describe(x.data) })) }; },
    addDatabase(id, { columns, rows = [], view, group_by, block, where } = {}) {
      if (!Array.isArray(columns) || !columns.length) throw new Error('A database needs at least one column');
      const d = { columns: [], rows: [] }; dbs.apply(d, { add_columns: columns, add_rows: rows, group_by, view });
      put(id, dbs.htmlOf(d), { block, where });
      return { id, added: true, rows: d.rows.length };
    },
    updateDatabase(id, database = 0, change = {}) {
      let r; base._editBlocks(id, h => {
        const list = dbs.findAll(h), x = list[database]; if (!x) throw new Error(list.length ? `There is no database ${database} on this page (they count from 0 to ${list.length - 1})` : 'There is no database on this page');
        r = dbs.apply(x.data, change); return h.slice(0, x.start) + dbs.htmlOf(x.data) + h.slice(x.end);
      });
      return { id, database, updated: true, new_row_ids: r.added.length ? r.added : undefined, values_emptied: r.emptied || undefined };
    },
    addImage(id, file, { alt = '', block, where } = {}) { put(id, `<img src="${pictureUrl(file)}" alt="${dbs.encode(String(alt))}">`, { block, where }); return { id, added: true }; },
    setPageCoverImage(id, file) {
      const p = one('SELECT trashed,kind FROM pages WHERE id=?', [id]); if (!p) throw new Error(`No page with id ${id}`); if (p.trashed) throw new Error('That page is in the Trash'); if (p.kind === 'daily') throw new Error('Daily notes have no cover');
      db.prepare('UPDATE pages SET cover=? WHERE id=?').run(pictureUrl(file), id); return { id, cover: 'picture' };
    },

    /** Daily notes with something in them, newest first (search_pages and list_pages leave them out). */
    listDailyNotes({ query, from, to, limit = 30 } = {}) {
      for (const d of [from, to]) if (d !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('from and to must be YYYY-MM-DD');
      const w = ["kind='daily'", 'trashed=0', "(trim(text, ' ' || char(9) || char(10) || char(13))!='' OR content LIKE '%<img%')"], p = [];
      if (query) { w.push("text LIKE ? ESCAPE '\\'"); p.push(`%${String(query).replace(/[%_\\]/g, m => '\\' + m)}%`); }
      if (from) { w.push('day>=?'); p.push(from); } if (to) { w.push('day<=?'); p.push(to); }
      return all(`SELECT id,day,substr(text,1,160) AS snippet FROM pages WHERE ${w.join(' AND ')} ORDER BY day DESC LIMIT ?`, [...p, Math.min(Math.max(limit, 1), 200)]);
    },
    /** A saved template goes for good; pages made from it stay. */
    deleteTemplate(id) { const t = one('SELECT name FROM templates WHERE id=?', [id]); if (!t) throw new Error(`No template with id ${id}`); db.prepare('DELETE FROM templates WHERE id=?').run(id); return { id, name: t.name, deleted: true }; },

    getSettings: () => settingsOut(settings.load(needSettings())),
    updateSettings(f = {}) {
      const patch = { popups: f.popups, taskLead: f.minutes_before_task, taskDayTime: f.time_for_tasks_without_time, dailyBrief: f.morning_brief, briefTime: f.morning_brief_time };
      const label = { taskLead: 'minutes_before_task', taskDayTime: 'time_for_tasks_without_time', briefTime: 'morning_brief_time' };
      for (const [k, list] of Object.entries(settings.CHOICES)) if (patch[k] !== undefined && !list.includes(patch[k])) throw new Error(`${label[k]} must be one of ${list.join(', ')}`);
      return settingsOut(settings.save(needSettings(), patch));
    },
  };
}
module.exports = { create, pictureType };
