// Nudges: small pop-ups at fixed times ("Snacks" at 11:00 and 16:30). Nothing to tick off, never overdue, not in the calendar.
// Stored as: times '11:00,16:30' (sorted) and repeat 'daily' or 'days:1,2,3,4,5' (0 = Sunday ... 6 = Saturday).
const { isDays, daysOf, normRepeat } = require('./repeat.cjs');

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const timesOf = n => String(n.times || '').split(',').filter(t => TIME.test(t));
const onDay = (n, d) => n.repeat === 'daily' || (isDays(n.repeat) && daysOf(n.repeat).has(d.getDay()));

/** Clean a list of times; throws when one is not a time of day. */
function cleanTimes(list) {
  const t = [...new Set((Array.isArray(list) ? list : String(list ?? '').split(',')).map(x => String(x).trim()).filter(Boolean).map(x => (/^\d:/.test(x) ? '0' + x : x)))].sort();
  const bad = t.find(x => !TIME.test(x)); if (bad) throw new Error(`Times must be HH:MM, got "${bad}"`);
  if (!t.length) throw new Error('A nudge needs at least one time');
  if (t.length > 48) throw new Error('At most 48 times a day');
  return t.join(',');
}
function cleanDays(repeat) {
  const r = normRepeat(repeat ?? 'daily');
  if (r !== 'daily' && !isDays(r)) throw new Error('A nudge repeats daily, weekdays, weekends or on chosen days like days:1,3,5 (0 = Sunday ... 6 = Saturday)');
  return r;
}
/** One emoji or letter: the pop-up has room for no more. */
const cleanIcon = icon => [...new Intl.Segmenter().segment(String(icon ?? '').trim())][0]?.segment ?? '';
module.exports = { cleanIcon, timesOf, onDay, cleanTimes, cleanDays };
