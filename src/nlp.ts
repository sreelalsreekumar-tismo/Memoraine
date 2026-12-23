// (the two small date helpers are repeated here so this file has no imports and can be tested on its own)
const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };

export type QuickTask = { title: string; due: string; time: string; priority: number; repeat: string };

const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const DAY_ABBR: Record<string, number> = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const MON_ABBR: Record<string, number> = { jan: 0, feb: 1, mar: 2, apr: 3, jun: 5, jul: 6, aug: 7, sep: 8, sept: 8, oct: 9, nov: 10, dec: 11 };
const pad = (n: number) => String(n).padStart(2, '0');

const monthIndex = (w: string) => { const s = w.toLowerCase(); const i = MONTHS.indexOf(s); return i >= 0 ? i : (MON_ABBR[s] ?? -1); };
const dayIndex = (w: string) => { const s = w.toLowerCase(); const i = DAYS.indexOf(s); return i >= 0 ? i : (DAY_ABBR[s] ?? -1); };

/** `n` months on, staying inside the month (31 Jan + 1 month = 28/29 Feb, not 3 Mar). */
const addMonths = (d: Date, n: number) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); x.setDate(Math.min(d.getDate(), new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate())); return x; };
/** Next date (after `from`) that falls on weekday `wd`; today's own weekday means a week from now. */
const nextWeekday = (from: Date, wd: number) => { const d = (wd - from.getDay() + 7) % 7; return addDays(from, d === 0 ? 7 : d); };

/**
 * Understand a task typed in plain words, like "call Ravi tomorrow 5pm !high every week".
 * Recognises: today, tomorrow, weekdays (and "next monday"), "in 3 days / 2 weeks / 1 month", "next week / month",
 * dates ("jan 5", "5 jan", "2026-12-25"), times ("5pm", "5:30pm", "17:30", "at 9", "noon"), priority ("!high", "!med", "!low", "!1-3", "high priority"),
 * repeats ("daily", "every day / week / month / year", "every monday"). What is recognised is removed from the title.
 */
export function parseQuickTask(input: string, now: Date = new Date()): QuickTask {
  let s = ` ${input} `; const out: QuickTask = { title: '', due: '', time: '', priority: 0, repeat: '' };
  const take = (re: RegExp, fn: (m: RegExpExecArray) => boolean | void) => { // run once on the first match; remove it unless fn says no
    const m = re.exec(s); if (!m) return false;
    if (fn(m) === false) return false;
    s = s.slice(0, m.index) + ' ' + s.slice(m.index + m[0].length); return true;
  };
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const weekdayDate = (phrase: string, wd: number) => /\bthis\s/i.test(phrase) && wd === today.getDay() ? today : nextWeekday(today, wd); // "this friday" on a Friday is today

  // priority
  take(/\s!(high|h|3|urgent)\b/i, () => { out.priority = 3; });
  take(/\s!(medium|med|m|2)\b/i, () => { out.priority = 2; });
  take(/\s!(low|l|1)\b/i, () => { out.priority = 1; });
  if (!out.priority) {
    take(/\s(high|urgent)\s+priority\b/i, () => { out.priority = 3; }) ||
    take(/\s(medium|normal)\s+priority\b/i, () => { out.priority = 2; }) ||
    take(/\slow\s+priority\b/i, () => { out.priority = 1; });
  }

  // repeat
  let weekdayRepeat = -1;
  take(/\severy\s+week\s?days?\b|\sweekdays\b|\severy\s+weekend\b|\sweekends\b/i, m => { out.repeat = /weekend/i.test(m[0]) ? 'days:0,6' : 'days:1,2,3,4,5'; }) ||
  take(/\severy\s+((?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)[a-z]*(?:(?:\s*(?:,|and|&)\s*|\s+)(?:sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)[a-z]*)+)\b/i, m => { const ds = m[1].split(/\s*(?:,|and|&)\s*|\s+/).map(w => dayIndex(w.toLowerCase().replace(/s$/, ''))); if (ds.some(x => x < 0)) return false; out.repeat = 'days:' + [...new Set(ds)].sort((a, b) => a - b).join(','); }) ||
  take(/\severy\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)s?\b/i, m => { out.repeat = 'weekly'; weekdayRepeat = dayIndex(m[1]); }) ||
  take(/\s(?:every\s+day|daily|everyday)\b/i, () => { out.repeat = 'daily'; }) ||
  take(/\s(?:every\s+week|weekly)\b/i, () => { out.repeat = 'weekly'; }) ||
  take(/\s(?:every\s+month|monthly)\b/i, () => { out.repeat = 'monthly'; }) ||
  take(/\s(?:every\s+year|yearly|annually)\b/i, () => { out.repeat = 'yearly'; });

  // time
  const setTime = (h: number, mi: number) => { if (h > 23 || mi > 59) return false; out.time = `${pad(h)}:${pad(mi)}`; };
  take(/\s(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i, m => { let h = +m[1]; if (h < 1 || h > 12) return false; if (/pm/i.test(m[3]) && h < 12) h += 12; if (/am/i.test(m[3]) && h === 12) h = 0; return setTime(h, +(m[2] ?? 0)); }) ||
  take(/\s(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/, m => setTime(+m[1], +m[2])) ||
  take(/\sat\s+(\d{1,2})\b(?!\s*(?:am|pm|:))/i, m => setTime(+m[1], 0)) ||
  take(/\s(?:at\s+)?noon\b/i, () => setTime(12, 0)) ||
  take(/\s(?:at\s+)?midnight\b/i, () => setTime(0, 0));

  // date
  let date: Date | null = null; const set = (d: Date) => { date = d; };
  take(/\s(\d{4})-(\d{2})-(\d{2})\b/, m => { const d = new Date(+m[1], +m[2] - 1, +m[3]); if (d.getMonth() !== +m[2] - 1) return false; set(d); }) ||
  take(/\sday\s+after\s+tomorrow\b/i, () => set(addDays(today, 2))) ||
  take(/\s(?:today|tonight)\b/i, m => { set(today); if (/tonight/i.test(m[0]) && !out.time) out.time = '20:00'; }) ||
  take(/\stomorrow\b/i, () => set(addDays(today, 1))) ||
  take(/\sin\s+(\d{1,3})\s*(day|days|week|weeks|month|months)\b/i, m => {
    const n = +m[1]; if (/month/i.test(m[2])) set(addMonths(today, n)); else set(addDays(today, n * (/week/i.test(m[2]) ? 7 : 1)));
  }) ||
  take(/\snext\s+week\b/i, () => set(addDays(today, 7))) ||
  take(/\snext\s+month\b/i, () => set(addMonths(today, 1))) ||
  take(/\s(?:on|next|this|by)\s+(sunday|monday|tuesday|wednesday|thursday|friday|saturday)\b(?!['’])/i, m => set(weekdayDate(m[0], dayIndex(m[1])))) ||
  take(/(?:^\s+|\s)(sunday|monday|tuesday|wednesday|thursday|friday|saturday)(?=\s*$)/i, m => set(nextWeekday(today, dayIndex(m[1])))) ||
  take(/\s(?:on|next|this|by)\s+(sun|mon|tues?|wed|thu(?:rs?)?|fri|sat)\b(?!['’])/i, m => set(weekdayDate(m[0], dayIndex(m[1])))) ||
  take(/\s(?:on\s+)?(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:,?\s+(\d{4}))?\b(?!\s*(?:am|pm|:))/i, m => {
    const mo = monthIndex(m[1]), dd = +m[2], yr = m[3] ? +m[3] : 0; if (mo < 0 || dd < 1 || dd > 31) return false;
    let d = new Date(yr || today.getFullYear(), mo, dd); if (d.getMonth() !== mo) return false; if (!yr && d < today) d = new Date(today.getFullYear() + 1, mo, dd); set(d);
  }) ||
  take(/\s(?:on\s+)?(\d{1,2})(?:st|nd|rd|th)?\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)(?:,?\s+(\d{4}))?\b/i, m => {
    const mo = monthIndex(m[2]), dd = +m[1], yr = m[3] ? +m[3] : 0; if (mo < 0 || dd < 1 || dd > 31) return false;
    let d = new Date(yr || today.getFullYear(), mo, dd); if (d.getMonth() !== mo) return false; if (!yr && d < today) d = new Date(today.getFullYear() + 1, mo, dd); set(d);
  });
  if (!date && weekdayRepeat >= 0) date = nextWeekday(today, weekdayRepeat);
  if (!date && out.repeat.startsWith('days:')) { const set = new Set(out.repeat.slice(5).split(',').map(Number)); let d = today; for (let i = 0; i < 8 && !set.has(d.getDay()); i++) d = addDays(d, 1); date = d; } // "every weekday": starts today if today qualifies
  if (!date && out.time) date = today; // "call Ravi 5pm" is for today
  if (date) out.due = iso(date);

  out.title = s.replace(/\s+/g, ' ').trim().replace(/^(?:on|at|by|due|for|in)\s+/i, '').replace(/\s+(?:on|at|by|due|for|in|every|next|this)$/i, '').trim();
  return out;
}
