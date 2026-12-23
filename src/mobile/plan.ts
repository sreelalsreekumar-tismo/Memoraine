// Which reminders to schedule on the phone for the next days. Pure, so it can be tested (no imports).
export type PlanTask = { id: number; title: string; due: string | null; status: string };
export type PlanEvent = { id: number; title: string; start: string; end: string | null; all_day: number; reminder: number; repeat: string };
export type Planned = { id: number; at: number; title: string; body: string };
const pad = (n: number) => String(n).padStart(2, '0');
const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const stamp = (day: string, time: string) => { const [y, m, d] = day.split('-').map(Number), [h, mi] = time.split(':').map(Number); return new Date(y, m - 1, d, h, mi).getTime(); };

export function planReminders(o: { tasks: PlanTask[]; events: PlanEvent[]; now: number; days?: number; taskLead: number; dayTime: string; max?: number; occurs: (e: PlanEvent, d: Date) => boolean }): Planned[] {
  const out: Omit<Planned, 'id'>[] = [], start = new Date(o.now); start.setHours(0, 0, 0, 0);
  for (let i = 0; i < (o.days ?? 14); i++) {
    const d = new Date(start); d.setDate(d.getDate() + i); const k = dayKey(d);
    for (const e of o.events) {
      if (e.reminder < 0 || !o.occurs(e, d)) continue;
      const time = e.all_day ? o.dayTime : e.start.slice(11, 16) || o.dayTime;
      out.push({ at: stamp(k, time) - (e.all_day ? 0 : e.reminder) * 60000, title: e.title, body: e.all_day ? 'Today' : `Starts at ${time}` + (e.reminder ? ` (in ${e.reminder} min)` : '') });
    }
  }
  for (const t of o.tasks) {
    if (t.status === 'done' || !t.due) continue;
    const day = t.due.slice(0, 10), has = t.due.length >= 16;
    out.push({ at: has ? stamp(day, t.due.slice(11, 16)) - o.taskLead * 60000 : stamp(day, o.dayTime), title: t.title, body: has ? `Task due at ${t.due.slice(11, 16)}` : 'Task due today' });
  }
  const limit = o.now + (o.days ?? 14) * 864e5;
  return out.filter(r => r.at > o.now && r.at <= limit).sort((a, b) => a.at - b.at).slice(0, o.max ?? 60).map((r, i) => ({ ...r, id: i + 1 }));
}
