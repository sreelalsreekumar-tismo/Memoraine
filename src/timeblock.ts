/** A task with a due date becomes a calendar event: starts at its time (or 9:00 when it has none) and lasts the chosen minutes (kept inside the day). */
export function timeBlock(due: string | null | undefined, minutes: number, fallback = '09:00') {
  if (!due || !/^\d{4}-\d{2}-\d{2}/.test(due)) return null;
  const day = due.slice(0, 10), time = due.length >= 16 ? due.slice(11, 16) : fallback;
  const [h, m] = time.split(':').map(Number);
  const end = Math.min(h * 60 + m + Math.max(5, minutes), 23 * 60 + 59);
  return { start: `${day}T${time}`, end: `${day}T${String(Math.floor(end / 60)).padStart(2, '0')}:${String(end % 60).padStart(2, '0')}` };
}
/** 25:00-style clock for the focus timer. */
export const clock = (seconds: number) => { const s = Math.max(0, Math.ceil(seconds)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
/** 95 -> "1h 35m", 40 -> "40m". */
export const spentLabel = (min: number) => min >= 60 ? `${Math.floor(min / 60)}h${min % 60 ? ' ' + (min % 60) + 'm' : ''}` : `${min}m`;
