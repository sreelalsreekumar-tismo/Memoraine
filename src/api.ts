declare global { interface Window { native: {
  all: (sql: string, p?: any[]) => Promise<any[]>;
  run: (sql: string, p?: any[]) => Promise<{ changes: number; id: number }>;
  save: (name: string, data: string) => Promise<boolean>;
  onNavigate: (cb: (v: string) => void) => void;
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
