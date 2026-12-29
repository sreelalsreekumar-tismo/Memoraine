// While the chosen data folder is unavailable the app works on this computer's own copy, which can be old. When the folder is back,
// this brings over what was added or changed on this computer in the meantime. Nothing in the folder is overwritten unless it is still
// exactly what this computer started from; otherwise the change arrives as a separate copy. Deletions are not carried over.
const IGNORE = new Set(['id', 'created_at', 'updated_at']);
const rowsOf = (db, table) => { try { return db.prepare(`SELECT * FROM ${table}`).all(); } catch { return []; } };
const byId = rows => new Map(rows.map(r => [r.id, r]));

/** base: this computer's copy as it was when it took over (null = there was none); local: the same copy now; target: the data in the folder. */
function importChanges(base, local, target, device) {
  const maps = { sections: new Map(), pages: new Map(), tasks: new Map() }, count = { pages: 0, tasks: 0, events: 0 };
  const colsOf = table => { const mine = new Set(local.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name)); return target.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name).filter(c => c !== 'id' && mine.has(c)); };
  const insert = (table, cols, row) => Number(target.prepare(`INSERT INTO ${table}(${cols.join(',')}) VALUES(${cols.map(() => '?').join(',')})`).run(...cols.map(c => row[c])).lastInsertRowid);
  const update = (table, cols, row, id) => target.prepare(`UPDATE ${table} SET ${cols.map(c => c + '=?').join(',')} WHERE id=?`).run(...cols.map(c => row[c]), id);
  const same = (a, b, cols) => cols.every(c => IGNORE.has(c) || (a[c] ?? '') === (b[c] ?? ''));
  const label = t => `${t || 'Untitled'} (changed on ${device})`;
  /** The rows added or changed here, each with what to do with it. */
  const changes = (table, cols, keep = () => true) => {
    const before = byId(base ? rowsOf(base, table) : []), there = byId(rowsOf(target, table));
    return rowsOf(local, table).filter(keep).flatMap(row => {
      const was = before.get(row.id), now = there.get(row.id);
      if (was && same(was, row, cols)) return [];
      return [{ row: { ...row }, was, untouched: !!(was && now && same(was, now, cols)) }];
    });
  };

  target.exec('BEGIN'); // all or nothing
  try {
    const localSections = byId(rowsOf(local, 'sections'));
    const section = id => {
      const s = localSections.get(id); if (!s) return null;
      if (!maps.sections.has(id)) {
        const hit = target.prepare('SELECT id FROM sections WHERE name=? ORDER BY id=? DESC, id LIMIT 1').get(s.name, id);
        maps.sections.set(id, hit ? hit.id : insert('sections', ['name', 'open'], s));
      }
      return maps.sections.get(id);
    };

    const pageCols = colsOf('pages'), placed = [];
    for (const { row, was, untouched } of changes('pages', pageCols)) {
      row.section_id = section(row.section_id); count.pages++;
      const daily = row.kind === 'daily' ? target.prepare("SELECT id,content,text FROM pages WHERE kind='daily' AND day=?").get(row.day) : null;
      if (untouched) { update('pages', pageCols, row, row.id); maps.pages.set(row.id, row.id); placed.push([row.id, row.parent_id]); }
      else if (daily) { // one note per day: add to the one that is there
        const extra = (key) => (was && row[key]?.startsWith(was[key] ?? '') ? row[key].slice((was[key] ?? '').length) : row[key] ?? '');
        target.prepare('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run((daily.content || '') + extra('content'), [daily.text, extra('text')].filter(Boolean).join('\n'), daily.id);
        maps.pages.set(row.id, daily.id); placed.push([daily.id, null]);
      } else {
        const id = insert('pages', pageCols, was ? { ...row, title: label(row.title) } : row);
        maps.pages.set(row.id, id); placed.push([id, row.parent_id]);
      }
    }
    const parent = (table, id) => (id == null ? null : maps[table].get(id) ?? (target.prepare(`SELECT id FROM ${table} WHERE id=?`).get(id) ? id : null));
    for (const [id, up] of placed) target.prepare('UPDATE pages SET parent_id=? WHERE id=?').run(parent('pages', up), id);

    const taskCols = colsOf('tasks'), tasks = [];
    for (const { row, was, untouched } of changes('tasks', taskCols)) {
      const twin = target.prepare('SELECT id FROM tasks WHERE title=? AND due IS ? AND repeat IS ? AND status=?').get(row.title, row.due, row.repeat, row.status); // both sides make the next copy of a repeating task
      if (twin && !untouched) { maps.tasks.set(row.id, twin.id); continue; }
      count.tasks++;
      if (untouched) { update('tasks', taskCols, row, row.id); maps.tasks.set(row.id, row.id); }
      else maps.tasks.set(row.id, insert('tasks', taskCols, was ? { ...row, title: label(row.title) } : row));
      tasks.push([maps.tasks.get(row.id), row.parent_id]);
    }
    for (const [id, up] of tasks) target.prepare('UPDATE tasks SET parent_id=? WHERE id=?').run(parent('tasks', up), id);

    const eventCols = colsOf('events');
    for (const { row, was, untouched } of changes('events', eventCols, e => !e.ext)) { // events of a linked calendar come from the calendar itself
      if (!untouched && target.prepare('SELECT id FROM events WHERE title=? AND start=? AND end IS ? AND repeat IS ? AND until IS ? AND skip IS ?').get(row.title, row.start, row.end, row.repeat, row.until, row.skip)) continue;
      count.events++;
      if (untouched) update('events', eventCols, row, row.id); else insert('events', eventCols, was ? { ...row, title: label(row.title) } : row);
    }
    const nudgeCols = colsOf('nudges');
    for (const { row, was, untouched } of changes('nudges', nudgeCols)) {
      if (untouched) update('nudges', nudgeCols, row, row.id);
      else if (!target.prepare('SELECT id FROM nudges WHERE title=? AND times=? AND repeat=?').get(row.title, row.times, row.repeat)) insert('nudges', nudgeCols, was ? { ...row, title: label(row.title) } : row);
    }
    const templateCols = colsOf('templates');
    for (const { row } of changes('templates', templateCols)) if (!target.prepare('SELECT id FROM templates WHERE name=? AND content=?').get(row.name, row.content)) insert('templates', templateCols, row);

    // links between the pages and tasks that came over point at their new numbers
    for (const [id] of placed) {
      const { content } = target.prepare('SELECT content FROM pages WHERE id=?').get(id);
      const next = String(content || '').replace(/\b(data-page-link|data-task-id)="(\d+)"/g, (all, attr, n) => { const to = maps[attr === 'data-task-id' ? 'tasks' : 'pages'].get(Number(n)); return to ? `${attr}="${to}"` : all; });
      if (next !== content) target.prepare('UPDATE pages SET content=? WHERE id=?').run(next, id);
    }
    target.exec('COMMIT');
  } catch (e) { target.exec('ROLLBACK'); throw e; }
  return count;
}
module.exports = { importChanges };
