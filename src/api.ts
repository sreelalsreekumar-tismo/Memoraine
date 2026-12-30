export type AppSettings = { popups: boolean; taskLead: number; taskDayTime: string; dailyBrief: boolean; briefTime: string };
export type IcsStatus = { connected: boolean; last: string; count: number; error: string; reminder: number };
export type DataFolder = { dir: string; defaultDir: string; shared: boolean; fallback: boolean; chosen?: string; pending?: boolean; file: string }; // fallback: the chosen folder is not available and the device's own copy is in use; pending (phone): changes not yet in the folder
declare global { interface Window { native: {
  all: (sql: string, p?: any[]) => Promise<any[]>;
  run: (sql: string, p?: any[]) => Promise<{ changes: number; id: number }>;
  save: (name: string, data: string) => Promise<boolean>;
  onNavigate: (cb: (v: string) => void) => void;
  settings: { get: () => Promise<AppSettings>; set: (patch: Partial<AppSettings>) => Promise<AppSettings> };
  ics: { status: () => Promise<IcsStatus>; set: (url: string) => Promise<IcsStatus>; sync: () => Promise<IcsStatus>; remove: () => Promise<IcsStatus>; setReminder: (min: number) => Promise<IcsStatus> };
  onDataChanged: (cb: (pageId?: number) => void) => () => void;
  dataFolder: { info: () => Promise<DataFolder>; choose: () => Promise<DataFolder | null>; useDefault: () => Promise<DataFolder | null> };
  backup: { export: () => Promise<{ count: number; dir: string } | null>; import: () => Promise<{ count: number; dir: string } | null> };
  setTheme: (t: 'light' | 'dark' | 'system') => Promise<void>;
  getAutostart: () => Promise<boolean>;
  mcpInfo: () => Promise<{ script: string; exe: string; packaged: boolean }>;
  setAutostart: (on: boolean) => Promise<boolean>;
  toast: (t: { title: string; sub: string; icon?: string; color?: string }) => Promise<void>;
} } }
const native = window.native;
const DATA_EVENT = 'memoraine:data';
/** Subscribe to task/event/nudge changes made anywhere in the app. Returns an unsubscribe function. */
export function onData(cb: () => void) { window.addEventListener(DATA_EVENT, cb); return () => window.removeEventListener(DATA_EVENT, cb); }
export const emitData = () => window.dispatchEvent(new Event(DATA_EVENT));
const PAGE_EVENT = 'memoraine:page';
/** A page was changed outside its editor (quick capture): an open editor must reload it. */
export const ANY_PAGE = -1; // stands for "any page": the whole data file was changed by another device
export const emitPageChanged = (id: number) => window.dispatchEvent(new CustomEvent(PAGE_EVENT, { detail: id }));
export function onPageChanged(cb: (id: number) => void) {
  const h = (e: Event) => cb((e as CustomEvent<number>).detail);
  window.addEventListener(PAGE_EVENT, h); return () => window.removeEventListener(PAGE_EVENT, h);
}
export const db = {
  ...native,
  run: async (sql: string, p?: any[]) => {
    const r = await native.run(sql, p);
    if (/^\s*(INSERT|UPDATE|DELETE)\b[^;]*\b(tasks|events|nudges)\b/i.test(sql)) window.dispatchEvent(new Event(DATA_EVENT));
    return r;
  },
};

/** Split text into user-perceived characters (keeps emoji with variation selectors, skin tones and ZWJ sequences whole). */
export function graphemes(text: string): string[] {
  return Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), s => s.segment);
}

/** Sections group top-level pages in the sidebar. Deleting one keeps its pages (they go back to the plain Pages list). */
export const addSection = async (name: string) => (await db.run('INSERT INTO sections(name) VALUES(?)', [name.trim() || 'New section'])).id;
export const renameSection = (id: number, name: string) => db.run("UPDATE sections SET name=? WHERE id=? AND ?!=''", [name.trim(), id, name.trim()]);
export const setSectionOpen = (id: number, open: boolean) => db.run('UPDATE sections SET open=? WHERE id=?', [open ? 1 : 0, id]);
export const deleteSection = async (id: number) => { await db.run('UPDATE pages SET section_id=NULL WHERE section_id=?', [id]); await db.run('DELETE FROM sections WHERE id=?', [id]); };
/** Put a page in a section (null = no section). A subpage becomes a top-level page there; its own subpages follow it. */
export const movePageToSection = (id: number, section: number | null) => db.run('UPDATE pages SET parent_id=NULL, section_id=? WHERE id=?', [section, id]);

/** Trash helpers. trashed: 0 = live, 1 = deleted by the user, 2 = deleted along with its parent page. One statement each. */
const TREE = 'WITH RECURSIVE d(id) AS (SELECT ? UNION ALL SELECT p.id FROM pages p JOIN d ON p.parent_id=d.id) ';
export const TRASH_DAYS = 30;
/** Whole days left before a trashed page is removed for good (never negative). */
export const daysLeft = (trashedAt: string | null | undefined, now = Date.now()) =>
  { const t = trashedAt ? new Date(trashedAt.replace(' ', 'T') + 'Z').getTime() : NaN; return Number.isNaN(t) ? TRASH_DAYS : Math.min(TRASH_DAYS, Math.max(0, TRASH_DAYS - Math.floor((now - t) / 864e5))); };
export const emptyTrash = () => db.run('DELETE FROM pages WHERE trashed>0');
export const trashPage = (id: number) => db.run(TREE + 'UPDATE pages SET trashed_at=CURRENT_TIMESTAMP, trashed=CASE WHEN id=? THEN 1 ELSE 2 END WHERE id IN (SELECT id FROM d) AND (id=? OR trashed=0)', [id, id, id]);
export const restorePage = async (id: number) => {
  await db.run('UPDATE pages SET parent_id=NULL WHERE id=? AND parent_id IN (SELECT id FROM pages WHERE trashed>0)', [id]); // its parent is still in the Trash: bring it back at the top level
  return db.run(TREE + 'UPDATE pages SET trashed=0, trashed_at=NULL WHERE id IN (SELECT id FROM d) AND (id=? OR trashed=2)', [id, id]);
};
export const deletePageForever = (id: number) => db.run(TREE + 'DELETE FROM pages WHERE id IN (SELECT id FROM d)', [id]);
export type Page = { id: number; parent_id: number | null; title: string; icon: string; content: string; text: string; favorite: number; trashed: number; trashed_at?: string | null; updated_at: string; kind?: string; day?: string | null; section_id?: number | null; cover?: string; tags?: string };
export type Section = { id: number; name: string; open: number };
/** "Wednesday, December 9" (or "Wed, Dec 9") for a YYYY-MM-DD day. */
export const dayLabel = (day: string, long = true) =>
  new Date(day + 'T00:00:00').toLocaleDateString(undefined, long ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', month: 'short', day: 'numeric' });
/** "Dec 3", with the weekday; the year only when it is not this year. */
export const shortDay = (day: string, today: string) =>
  new Date(day + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
/** Id of the daily note for a day, creating the (empty) note the first time. */
/** SQL condition: the page has something written (text, or an image). A cleared editor leaves blank lines in `text`, and SQLite's trim() only strips spaces, so newlines and tabs are listed too. */
export const WRITTEN = "(length(trim(text, ' ' || char(9) || char(10) || char(13)))>0 OR content LIKE '%<img%')";
export async function openDailyNote(day: string): Promise<number> {
  const find = async () => (await db.all("SELECT id FROM pages WHERE kind='daily' AND day=?", [day]))[0]?.id as number | undefined;
  const found = await find(); if (found) return found;
  try { return (await db.run("INSERT INTO pages(title,kind,day) VALUES(?,'daily',?)", [day, day])).id; }
  catch { return (await find())!; } // created by someone else a moment ago: the unique index refused a second one
}
export type Task = { id: number; title: string; notes: string; due: string | null; priority: number; status: string; repeat: string; anchor?: string };
/** A small pop-up at fixed times, with nothing to tick off. times: '11:00,16:30'; repeat: 'daily' or 'days:1,2,3'. */
export type Nudge = { id: number; title: string; icon: string; times: string; repeat: string; active: number };
export type Ev = { id: number; title: string; start: string; end: string | null; all_day: number; color: string; reminder: number; repeat: string; until?: string; skip?: string; ext?: string; link?: string /* where to join it online */ }; // until: last day of a repeating event; skip: its removed days, comma-separated

/** Is there still something to join? Not once the event is over. (An event without an end: an hour.) */
export const canJoin = (e: Partial<Ev>, now = new Date()) => {
  if (!/^https:\/\//.test(e.link ?? '') || !e.start) return false;
  return now.getTime() < (e.all_day ? new Date(e.start.slice(0, 10) + 'T23:59:59').getTime() : e.end ? new Date(e.end).getTime() : new Date(e.start).getTime() + 3600000);
};
export const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
export const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

function addMonths(d: Date, n: number, day: number = d.getDate()) { // month-end safe: Jan 31 + 1 month is Feb 28, not Mar 3. `day` is the day the series started on, so it returns to the 31st afterwards.
  d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(day, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
}
export const isDays = (r: string) => r.startsWith('days:');
export const daysOf = (r: string) => new Set(r.slice(5).split(',').filter(x => x.trim() !== '').map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6));
export function nextRepeat(date: string, repeat: string, anchor?: string | null): string {
  const d = new Date(date.slice(0, 10) + 'T00:00:00'), day = anchor && /^\d{4}-\d{2}-\d{2}/.test(anchor) ? +anchor.slice(8, 10) : d.getDate();
  if (repeat === 'daily') d.setDate(d.getDate() + 1);
  else if (repeat === 'weekly') d.setDate(d.getDate() + 7);
  else if (isDays(repeat)) { const set = daysOf(repeat); if (!set.size) return date; do d.setDate(d.getDate() + 1); while (!set.has(d.getDay())); }
  else if (repeat === 'monthly') addMonths(d, 1, day);
  else if (repeat === 'yearly') addMonths(d, 12, day);
  return iso(d) + date.slice(10);
}

const dimOf = (d: Date) => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
/** The last day an event covers: an end at exactly 00:00 belongs to the day before. */
const lastDay = (e: Ev) => { const d = e.end!.slice(0, 10); if (e.end!.slice(11, 16) !== '00:00') return d; const x = new Date(d + 'T00:00:00'); x.setDate(x.getDate() - 1); return iso(x); };
/** The colour an event starts with. It is shown as the theme's own light event colour (--event), and so are Google events; only a colour you picked yourself differs. */
export const STANDARD_COLOR = '#2383e2';
export const eventColor = (e: Pick<Ev, 'color' | 'ext'>) => (e.ext || !e.color || e.color === STANDARD_COLOR ? 'var(--event)' : e.color);
// does a (possibly repeating) event occur on date d?
export function occurs(e: Ev, d: Date): boolean {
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

/** The time to show for an event on a day: an event of several days starts only on its first. */
export const eventTime = (e: Ev, day: string) => (e.all_day ? 'All day' : !e.repeat && e.start.slice(0, 10) < day ? 'Ongoing' : e.start.slice(11, 16));

/** False when the end date and the removed days leave a repeating event without a single day, so nothing would show it any more. */
export function hasDays(e: Ev): boolean {
  if (!e.repeat || !e.until) return true;
  let left = 366 * ((e.skip ? e.skip.split(',').length : 0) + 2); // within a year there is a next day, unless it was removed
  for (let d = new Date(e.start.slice(0, 10) + 'T00:00:00'); iso(d) <= e.until && left-- > 0; d = addDays(d, 1)) if (occurs(e, d)) return true;
  return false;
}

/** Create the next copy of a repeating task (keeps notes), unless an identical open one is already waiting. */
export async function queueNext(t: Task) {
  const anchor = t.anchor || (t.due ?? '').slice(0, 10), due = nextRepeat(t.due ?? '', t.repeat, anchor); // anchor: the day the series started on
  const dup = await db.all("SELECT id FROM tasks WHERE title=? AND due=? AND repeat=? AND status!='done'", [t.title, due, t.repeat]);
  if (!dup.length) await db.run('INSERT INTO tasks(title,notes,due,priority,repeat,anchor) VALUES(?,?,?,?,?,?)', [t.title, t.notes ?? '', due, t.priority, t.repeat, anchor]);
}
// tick/untick a task; completing a repeating task creates the next one
export async function toggleTask(t: Task) {
  if (t.status !== 'done') {
    await db.run("UPDATE tasks SET status='done' WHERE id=?", [t.id]);
    if (t.repeat && t.due) await queueNext(t);
  } else await db.run("UPDATE tasks SET status='todo' WHERE id=?", [t.id]);
}
