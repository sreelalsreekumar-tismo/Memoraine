declare global { interface Window { native: {
  all: (sql: string, p?: any[]) => Promise<any[]>;
  run: (sql: string, p?: any[]) => Promise<{ changes: number; id: number }>;
  save: (name: string, data: string) => Promise<boolean>;
  onNavigate: (cb: (v: string) => void) => void;
  getAutostart: () => Promise<boolean>;
  setAutostart: (on: boolean) => Promise<boolean>;
  toast: (t: { title: string; sub: string; icon?: string; color?: string }) => Promise<void>;
} } }
export const db = window.native;

export type Page = { id: number; parent_id: number | null; title: string; icon: string; content: string; text: string; favorite: number; trashed: number; updated_at: string };
export type Task = { id: number; title: string; notes: string; due: string | null; priority: number; status: string; repeat: string };
export type Ev = { id: number; title: string; start: string; end: string | null; all_day: number; color: string; reminder: number; repeat: string };

export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export function nextRepeat(date: string, repeat: string): string {
  const d = new Date(date.slice(0, 10) + 'T00:00:00');
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (repeat === 'monthly') d.setMonth(d.getMonth() + 1);
  else if (repeat === 'yearly') d.setFullYear(d.getFullYear() + 1);
  return iso(d) + date.slice(10);
}

// does a (possibly repeating) event occur on date d?
export function occurs(e: Ev, d: Date): boolean {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00'), k = iso(d);
  if (e.start.slice(0, 10) === k) return true;
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  if (e.repeat === 'monthly') return d.getDate() === s.getDate();
  if (e.repeat === 'yearly') return d.getDate() === s.getDate() && d.getMonth() === s.getMonth();
  return false;
}

// tick/untick a task; completing a repeating task creates the next one
export async function toggleTask(t: Task) {
  if (t.status !== 'done') {
    await db.run("UPDATE tasks SET status='done' WHERE id=?", [t.id]);
    if (t.repeat && t.due) await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [t.title, nextRepeat(t.due, t.repeat), t.priority, t.repeat]);
  } else await db.run("UPDATE tasks SET status='todo' WHERE id=?", [t.id]);
}
