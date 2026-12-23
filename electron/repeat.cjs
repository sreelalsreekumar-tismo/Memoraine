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
module.exports = { isDays, daysOf, normRepeat, nextRepeat, rollForward };
