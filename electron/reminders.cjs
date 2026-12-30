// Background reminder scheduler: runs in the main process so it works while the window is hidden.
const { iso } = require('./dates.cjs');
const { occurs } = require('./repeat.cjs');
const nudges = require('./nudges.cjs');

const WINDOW = 5 * 60000; // still fire if we are up to 5 min late (e.g. after wake from sleep)
const DAY_TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00', '12:00']; // when a task with only a date reminds you
const newSeen = () => ({ due: new Map(), quiet: new Map(), at: 0, outside: 0 });
const JUST_NOW = 2 * 60000;
/** One task, also when another data folder is opened in which a different task has the same number. */
const keyOf = t => `${t.id}|${t.created_at}`;
/**
 * A task that was just added, or just moved to another date or time, must not pop up at that same moment: you know about it, you are typing it.
 * Added: not seen before and made in the last two minutes. (A task that arrives from another device, or with another data folder, was made earlier;
 * the copies that a repeating task makes by itself have an `anchor`.) Moved: seen before, with another date. Nothing counts as moved after a pause
 * (the computer slept) or when another device changed the data: that did not happen here, at this moment.
 */
function justAdded(db, now, seen, outside = 0) {
  const out = new Set(), here = Math.abs(now.getTime() - seen.at) <= JUST_NOW && outside === seen.outside;
  for (const t of db.prepare('SELECT id,due,anchor,created_at,status FROM tasks').all()) {
    const k = keyOf(t), due = t.status === 'done' ? '' : t.due || '', known = seen.due.has(k);
    if (known && seen.due.get(k) === due) continue;
    const made = Date.parse(String(t.created_at).replace(' ', 'T') + 'Z');
    if (due && (known ? here : !t.anchor && Math.abs(now.getTime() - made) <= JUST_NOW)) out.add(t.id);
    seen.due.set(k, due); seen.quiet.delete(k);
  }
  seen.at = now.getTime(); seen.outside = outside;
  return out;
}
const TASK_LEADS = [0, 5, 10, 15, 30]; // minutes before a task's due time that its pop-up can appear

/**
 * Which pop-ups are due at `now`? `fired` remembers what was already shown today. Pure apart from `fired`, so tests can drive the clock.
 * Events pop up `reminder` minutes before they start. A task with a time pops up `taskLead` minutes before it is due;
 * a task with only a date pops up at 09:00 that day. A nudge pops up at each of its times; one that was missed is not made up for.
 * `seen` (from newSeen) is what tells a task you just added from one that was there: see justAdded. `outside` is a number that changes when another device changed the data.
 */
function check(db, now, fired, taskLead = 10, dayTime = '09:00', seen = null, outside = 0) {
  const today = iso(now), out = [], endOfDay = new Date(`${today}T23:59:59`).getTime(); // all-day things stay due all day, so starting the computer late (after 9:05) still shows them
  for (const k of fired) if (!k.endsWith(today)) fired.delete(k); // forget old days
  for (const e of db.prepare('SELECT * FROM events').all()) {
    if (e.reminder < 0 || !(e.repeat ? occurs(e, now) : e.start.slice(0, 10) === today)) continue; // -1 = reminders turned off; an event of several days pops up on its first
    const time = e.all_day ? '09:00' : (e.start.slice(11, 16) || '09:00');
    const at = new Date(`${today}T${time}:00`);
    const trigger = at.getTime() - (e.all_day ? 0 : e.reminder) * 60000;
    const key = `${e.ext ? 'x' + e.title + e.start : 'e' + e.id}|${today}`; // synced events get new ids on every sync
    if (!fired.has(key) && now.getTime() >= trigger && now.getTime() < (e.all_day ? endOfDay : at.getTime() + WINDOW)) {
      fired.add(key);
      const mins = Math.round((at.getTime() - now.getTime()) / 60000);
      out.push({ title: e.title, color: e.ext || e.color === '#2383e2' ? '#2f7f73' : e.color, icon: '📅', // the standard colour, as in the calendar
        sub: e.all_day ? 'Today, all day' : mins > 0 ? `Starts in ${mins} min, at ${time}` : `Starting now, ${time}`, link: e.link || undefined });
    }
  }
  const dayAt = DAY_TIMES.includes(dayTime) ? dayTime : '09:00';
  const lead = TASK_LEADS.includes(taskLead) ? taskLead : 10;
  const added = seen ? justAdded(db, now, seen, outside) : new Set();
  for (const t of db.prepare("SELECT * FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)=?").all(today)) {
    const hasTime = t.due.length > 10;
    const at = new Date(hasTime ? t.due : `${today}T${dayAt}:00`);
    const trigger = at.getTime() - (hasTime ? lead : 0) * 60000;
    const key = `t${t.id}|${today}`;
    // added after its reminder should have come: one with a time comes at that time instead, one without stays quiet today
    if (added.has(t.id) && now.getTime() >= trigger) seen.quiet.set(keyOf(t), hasTime && at.getTime() > now.getTime() ? at.getTime() : endOfDay);
    if (now.getTime() < (seen?.quiet.get(keyOf(t)) ?? 0)) continue;
    if (!fired.has(key) && now.getTime() >= trigger && now.getTime() < (hasTime ? at.getTime() + WINDOW : endOfDay)) {
      fired.add(key);
      const mins = Math.round((at.getTime() - now.getTime()) / 60000);
      out.push({ title: t.title, color: '#2f7f73', icon: '✅',
        sub: !hasTime ? 'Task due today' : mins > 0 ? `Due in ${mins} min, at ${t.due.slice(11, 16)}` : `Due now, ${t.due.slice(11, 16)}`, kind: 'task', id: t.id, made: t.created_at });
    }
  }
  for (const n of db.prepare('SELECT * FROM nudges WHERE active=1').all()) {
    if (!nudges.onDay(n, now)) continue;
    for (const time of nudges.timesOf(n)) {
      const late = now.getTime() - new Date(`${today}T${time}:00`).getTime(), key = `n${n.id}|${time}|${today}`;
      if (fired.has(key) || late < 0 || late >= WINDOW) continue;
      fired.add(key); out.push({ title: n.title, color: '#d9730d', icon: n.icon || '🔔', sub: `Reminder at ${time}`, kind: 'nudge', id: n.id });
    }
  }
  return out;
}

const BRIEF_TIMES = ['06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'];
const hhmm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');

/** The morning summary: how many events and tasks today, and what is overdue. */
function buildBrief(db, now) {
  const today = iso(now);
  const events = db.prepare('SELECT * FROM events').all().filter(e => occurs(e, now)).sort((a, b) => (a.all_day ? '' : a.start.slice(11, 16)).localeCompare(b.all_day ? '' : b.start.slice(11, 16)));
  const due = Number(db.prepare("SELECT COUNT(*) n FROM tasks WHERE status!='done' AND substr(due,1,10)=?").get(today).n);
  const late = Number(db.prepare("SELECT COUNT(*) n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?").get(today).n);
  const h = now.getHours(), greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const parts = [];
  if (events.length) parts.push(`${events.length} ${events.length === 1 ? 'event' : 'events'}`);
  if (due) parts.push(`${due} ${due === 1 ? 'task' : 'tasks'} due`);
  if (late) parts.push(`${late} overdue`);
  const first = events.find(e => !e.all_day && (e.repeat || e.start.slice(0, 10) === today) && e.start.slice(11, 16) > hhmm(now));
  let sub = parts.length ? parts.join(', ') : 'Nothing scheduled today. Enjoy the open time';
  if (first) sub += `, first at ${first.start.slice(11, 16)}`;
  return { title: greet, sub, color: '#2f7f73', icon: '☀️', counts: { events: events.length, due, late } };
}
/** Should the morning brief show now? Once a day, from the chosen time on. */
const briefDue = (s, now) => !!s.dailyBrief && BRIEF_TIMES.includes(s.briefTime) && hhmm(now) >= s.briefTime && s.lastBrief !== iso(now);
/** Snoozed pop-ups whose time has come: [{ due: [...], rest: [...] }]. */
const splitSnoozed = (list, nowMs) => ({ due: list.filter(x => x.at <= nowMs), rest: list.filter(x => x.at > nowMs) });
/** When a snooze choice ends: 'tomorrow' is 09:00 the next day (the day reminder time), anything else is that many minutes. */
function snoozeAt(choice, now, dayTime = '09:00') {
  if (choice === 'tomorrow') { const d = new Date(now); d.setDate(d.getDate() + 1); const [h, m] = (DAY_TIMES.includes(dayTime) ? dayTime : '09:00').split(':').map(Number); d.setHours(h, m, 0, 0); return d.getTime(); }
  const mins = Number(choice); return now.getTime() + ([5, 10, 30, 60].includes(mins) ? mins : 10) * 60000;
}

/** `use(fn)` runs fn with the open database (and returns nothing while there is none). `taskLead` is a function so a change in Settings applies at once; `outside`: see check. */
function start(use, notify, taskLead = () => 10, dayTime = () => '09:00', outside = () => 0) {
  const fired = new Set(), seen = newSeen();
  const tick = () => {
    try { for (const n of use(db => check(db, new Date(), fired, taskLead(), dayTime(), seen, outside())) || []) notify(n); }
    catch (err) { console.error('reminder tick failed', err); }
  };
  tick();
  return setInterval(tick, 15000);
}
/** A snoozed task that was finished, or a nudge that was switched off, stays quiet; so does one that was deleted. */
const STILL = { nudge: 'SELECT 1 FROM nudges WHERE id=? AND active=1', task: "SELECT 1 FROM tasks WHERE id=? AND status!='done'" };
const stillWanted = (db, x) => !STILL[x.kind] || !x.id || !!db.prepare(STILL[x.kind]).get(x.id);
/** A snoozed pop-up as it should come back: with the name its task has now, because "Done" only ticks the task that is named on the pop-up. null: not wanted any more. */
function again(db, x) {
  if (!stillWanted(db, x)) return null;
  if (x.kind !== 'task' || !x.id) return x;
  const t = db.prepare('SELECT title,created_at FROM tasks WHERE id=?').get(x.id);
  return x.made && x.made !== t.created_at ? x : { ...x, title: t.title }; // another task with the same number (another data folder): the old name stays, so Done cannot tick the wrong one
}
module.exports = { again, stillWanted, start, check, newSeen, TASK_LEADS, DAY_TIMES, BRIEF_TIMES, buildBrief, briefDue, splitSnoozed, snoozeAt };
