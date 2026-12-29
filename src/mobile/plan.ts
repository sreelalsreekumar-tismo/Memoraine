// Which reminders to schedule on the phone for the next days. Pure, so it can be tested (no imports).
export type PlanTask = { id: number; title: string; due: string | null; status: string; created_at?: string };
export type PlanEvent = { id: number; title: string; start: string; end: string | null; all_day: number; reminder: number; repeat: string; until?: string; skip?: string };
export type PlanNudge = { title: string; times: string; repeat: string; icon?: string }; // only the ones that are switched on
export type Planned = { id: number; at: number; title: string; body: string };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (day: string, time: string) => { const [y, m, d] = day.split('-').map(Number), [h, mi] = time.split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };

/** What the planner needs from the database. */
export const reminderData = (db: { prepare: (sql: string) => { all: () => any[] } }) => ({
  tasks: db.prepare('SELECT id,title,due,status,created_at FROM tasks').all() as PlanTask[],
  events: db.prepare('SELECT id,title,start,end,all_day,reminder,repeat,until,skip FROM events').all() as PlanEvent[],
  nudges: db.prepare('SELECT title,times,repeat,icon FROM nudges WHERE active=1').all() as PlanNudge[] });
/** Does this statement change something that reminders are planned from? */
export const changesReminders = (sql: string) => /\b(tasks|events|nudges)\b/i.test(sql);

export function planReminders(o: { tasks: PlanTask[]; events: PlanEvent[]; nudges?: PlanNudge[]; now: number; days?: number; taskLead: number; dayTime: string; max?: number; occurs: (e: PlanEvent, d: Date) => boolean }): Planned[] {
  const out: Omit<Planned, 'id'>[] = [], start = new Date(o.now); start.setHours(0, 0, 0, 0);
  for (let i = 0; i < (o.days ?? 14); i++) {
    const d = new Date(start); d.setDate(d.getDate() + i); const k = dayKey(d);
    for (const e of o.events) {
      if (e.reminder < 0 || !(e.repeat ? o.occurs(e, d) : e.start.slice(0, 10) === k)) continue; // an event of several days rings on its first
      const time = e.all_day ? o.dayTime : e.start.slice(11, 16) || o.dayTime;
      out.push({ at: stamp(k, time) - (e.all_day ? 0 : e.reminder) * 60000, title: e.title, body: e.all_day ? 'Today' : `Starts at ${time}` + (e.reminder ? ` (in ${e.reminder} min)` : '') });
    }
  }
  for (const t of o.tasks) {
    if (t.status === 'done' || !t.due) continue;
    const day = t.due.slice(0, 10), has = t.due.length >= 16;
    const time = has ? stamp(day, t.due.slice(11, 16)) : 0, early = time - o.taskLead * 60000, made = t.created_at ? Date.parse(t.created_at.replace(' ', 'T') + 'Z') : 0;
    // added when the early warning was already past: ring at the time itself
    out.push({ at: !has ? stamp(day, o.dayTime) : made >= early ? time : early, title: t.title, body: has ? `Task due at ${t.due.slice(11, 16)}` : 'Task due today' });
  }
  const small: Omit<Planned, 'id'>[] = [];
  for (let i = 0; i < (o.days ?? 14); i++) {
    const d = new Date(start); d.setDate(d.getDate() + i);
    for (const n of o.nudges ?? []) {
      if (n.repeat !== 'daily' && !n.repeat.replace('days:', '').split(',').includes(String(d.getDay()))) continue;
      for (const time of n.times.split(',').filter(Boolean)) small.push({ at: stamp(dayKey(d), time), title: (n.icon ? n.icon + ' ' : '') + n.title, body: `Reminder at ${time}` });
    }
  }
  // Android takes a limited number of planned notifications: events and tasks first, then as many of the next nudges as fit
  const limit = o.now + (o.days ?? 14) * 864e5, max = o.max ?? 200;
  const next = (list: Omit<Planned, 'id'>[], n: number) => list.filter(r => r.at > o.now && r.at <= limit).sort((a, b) => a.at - b.at).slice(0, n);
  const first = next(out, max);
  return [...first, ...next(small, max - first.length)].sort((a, b) => a.at - b.at).map((r, i, all) => {
    // the number says when it rings: planning again never reuses the number of one that is still on the screen, which Android would take away
    let same = 0; while (all[i - same - 1]?.at === r.at) same++;
    return { ...r, id: (Math.floor(r.at / 60000) % 2 ** 25) * 64 + (same % 64) };
  });
}
