// Repeat rules. A repeat is '', 'daily', 'weekly', 'monthly', 'yearly', or 'days:1,2,3,4,5' (chosen weekdays, 0 = Sunday ... 6 = Saturday).
const { iso } = require('./dates.cjs');

const isDays = r => typeof r === 'string' && r.startsWith('days:');
const daysOf = r => new Set(String(r).slice(5).split(',').filter(x => x.trim() !== '').map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6));
/** Clean a repeat value; chosen weekdays are sorted and de-duplicated, seven days become 'daily', none becomes ''. Returns null when it is not a repeat at all. */
function normRepeat(r) {
  r = String(r ?? '').trim().toLowerCase();
  if (['', 'daily', 'weekly', 'monthly', 'yearly'].includes(r)) return r;
  if (r === 'weekdays') r = 'days:1,2,3,4,5'; else if (r === 'weekends') r = 'days:0,6';
  if (!isDays(r)) return null;
  const s = [...daysOf(r)].sort((a, b) => a - b);
  return s.length === 0 ? '' : s.length === 7 ? 'daily' : 'days:' + s.join(',');
}
const dimOf = (d) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
/** The last day an event covers: an end at exactly 00:00 belongs to the day before. */
const lastDay = (e) => { const d = e.end.slice(0, 10); if (e.end.slice(11, 16) !== '00:00') return d; const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - 1); return iso(x); };
/** Does a (possibly repeating) event happen on day d? src/api.ts has the same rule for the screens; tests/repeat-end.test.mjs compares them. */
function occurs(e, d) {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00'), k = iso(d);
  if (e.repeat && ((e.until && k > e.until) || (e.skip && e.skip.split(',').includes(k)))) return false; // after its last day, or a day that was removed
  if (e.start.slice(0, 10) === k) return true;
  if (!e.repeat && e.end && !e.all_day && e.end.length >= 10 && k > e.start.slice(0, 10) && k <= lastDay(e)) return true; // multi-day event
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  if (isDays(e.repeat)) return daysOf(e.repeat).has(d.getDay());
  const day = Math.min(s.getDate(), dimOf(d)); // a 31st event lands on the last day of shorter months
  if (e.repeat === 'monthly') return d.getDate() === day;
  if (e.repeat === 'yearly') return d.getDate() === day && d.getMonth() === s.getMonth();
  return false;
}
/** False when the end date and the removed days leave a repeating event without a single day, so nothing would show it any more. */
function hasDays(e) {
  if (!e.repeat || !e.until) return true;
  let left = 366 * ((e.skip ? e.skip.split(',').length : 0) + 2); // within a year there is a next day, unless it was removed
  for (const d = new Date(e.start.slice(0, 10) + 'T00:00:00'); iso(d) <= e.until && left-- > 0; d.setDate(d.getDate() + 1)) if (occurs(e, d)) return true;
  return false;
}
function addMonths(d, n, day = d.getDate()) {
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
}
/** The date after `date` that the repeat lands on (the time part, if any, is kept). */
function nextRepeat(date, repeat, anchor) {
  const d = new Date(date.slice(0, 10) + 'T00:00:00'), day = anchor && /^\d{4}-\d{2}-\d{2}/.test(anchor) ? +anchor.slice(8, 10) : d.getDate();
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (isDays(repeat)) { const set = daysOf(repeat); if (!set.size) return date; do d.setDate(d.getDate() + 1); while (!set.has(d.getDay())); }
  else if (repeat === 'monthly') addMonths(d, 1, day);
  else if (repeat === 'yearly') addMonths(d, 12, day);
  return iso(d) + date.slice(10);
}
/**
 * A repeating task that was not finished must not stop the series: for every open repeating task whose date has passed,
 * make the following copies up to today, so today's one is always there next to the missed one(s).
 * Returns how many tasks were added.
 */
function rollForward(db, today = iso(new Date())) {
  let added = 0;
  const open = db.prepare("SELECT * FROM tasks WHERE status!='done' AND repeat!='' AND due IS NOT NULL AND substr(due,1,10)<?").all(today);
  const dup = db.prepare("SELECT id FROM tasks WHERE title=? AND due=? AND repeat=? AND status!='done'");
  const ins = db.prepare('INSERT INTO tasks(title,notes,due,priority,repeat,anchor) VALUES(?,?,?,?,?,?)');
  for (const t of open) {
    const anchor = t.anchor || t.due.slice(0, 10); let due = t.due;
    for (let i = 0; i < 400; i++) {
      const next = nextRepeat(due, t.repeat, anchor); if (next === due) break;
      due = next;
      if (!dup.get(t.title, due, t.repeat)) { ins.run(t.title, t.notes ?? '', due, t.priority, t.repeat, anchor); added++; }
      if (due.slice(0, 10) >= today) break;
    }
  }
  return added;
}
/** The copy that follows a finished repeating task (src/api.ts has the same rule for the screens). made: it was added now, not there already. */
function queueNext(db, t) {
  const anchor = t.anchor || t.due.slice(0, 10), due = nextRepeat(t.due, t.repeat, anchor);
  const dup = db.prepare("SELECT id FROM tasks WHERE title=? AND due=? AND repeat=? AND status!='done'").get(t.title, due, t.repeat);
  if (dup) return { id: dup.id, due, made: false };
  return { id: Number(db.prepare('INSERT INTO tasks(title,notes,due,priority,repeat,anchor) VALUES(?,?,?,?,?,?)').run(t.title, t.notes ?? '', due, t.priority, t.repeat, anchor).lastInsertRowid), due, made: true };
}
/**
 * "Done" on a pop-up: tick the task, exactly as in the app. Returns null when it is not the task the pop-up was about any more (deleted, or renamed),
 * otherwise what is needed to undo it: the status it had, and the next copy if one was added.
 */
function finishTask(db, id, title) {
  const t = db.prepare('SELECT * FROM tasks WHERE id=? AND title=?').get(id, title);
  if (!t) return null;
  if (t.status === 'done') return { id, was: null, next: null, nextDue: '' }; // finished somewhere else in the meantime: nothing to do, and nothing to undo
  db.exec('BEGIN');
  try {
    db.prepare("UPDATE tasks SET status='done' WHERE id=?").run(id);
    const n = t.repeat && t.due ? queueNext(db, t) : null;
    db.exec('COMMIT');
    return { id, was: t.status, next: n?.made ? n.id : null, nextDue: n?.due ?? '' };
  } catch (e) { db.exec('ROLLBACK'); throw e; }
}
/** Take finishTask back: the task gets its old status, and the copy that was added for it goes away. */
function unfinishTask(db, f) {
  if (!f?.was) return;
  db.prepare("UPDATE tasks SET status=? WHERE id=? AND status='done'").run(f.was, f.id);
  if (f.next) db.prepare("DELETE FROM tasks WHERE id=? AND status='todo'").run(f.next);
}
module.exports = { isDays, daysOf, normRepeat, occurs, hasDays, nextRepeat, rollForward, queueNext, finishTask, unfinishTask };
