// Background reminder scheduler: runs in the main process so it works while the window is hidden.
const { iso } = require('./dates.cjs');

const WINDOW = 5 * 60000; // still fire if we are up to 5 min late (e.g. after wake from sleep)
const DAY_TIMES = ['06:00', '07:00', '08:00', '09:00', '10:00', '12:00']; // when a task with only a date reminds you
const TASK_LEADS = [0, 5, 10, 15, 30]; // minutes before a task's due time that its pop-up can appear

const dimOf = d => new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
function occursToday(e, d) {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00');
  if (e.start.slice(0, 10) === iso(d)) return true;
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  const day = Math.min(s.getDate(), dimOf(d)); // a 31st event lands on the last day of shorter months
  if (e.repeat === 'monthly') return d.getDate() === day;
  if (e.repeat === 'yearly') return d.getDate() === day && d.getMonth() === s.getMonth();
  return false;
}

/**
 * Which pop-ups are due at `now`? `fired` remembers what was already shown today. Pure apart from `fired`, so tests can drive the clock.
 * Events pop up `reminder` minutes before they start. A task with a time pops up `taskLead` minutes before it is due;
 * a task with only a date pops up at 09:00 that day.
 */
function check(db, now, fired, taskLead = 10, dayTime = '09:00') {
  const today = iso(now), out = [], endOfDay = new Date(`${today}T23:59:59`).getTime(); // all-day things stay due all day, so starting the computer late (after 9:05) still shows them
  for (const k of fired) if (!k.endsWith(today)) fired.delete(k); // forget old days
  for (const e of db.prepare('SELECT * FROM events').all()) {
    if (e.reminder < 0 || !occursToday(e, now)) continue; // -1 = this event has reminders turned off
    const time = e.all_day ? '09:00' : (e.start.slice(11, 16) || '09:00');
    const at = new Date(`${today}T${time}:00`);
    const trigger = at.getTime() - (e.all_day ? 0 : e.reminder) * 60000;
    const key = `${e.ext ? 'x' + e.title + e.start : 'e' + e.id}|${today}`; // synced events get new ids on every sync
    if (!fired.has(key) && now.getTime() >= trigger && now.getTime() < (e.all_day ? endOfDay : at.getTime() + WINDOW)) {
      fired.add(key);
      const mins = Math.round((at.getTime() - now.getTime()) / 60000);
      out.push({ title: e.title, color: e.color, icon: '📅',
        sub: e.all_day ? 'Today · all day' : mins > 0 ? `Starts in ${mins} min · ${time}` : `Starting now · ${time}` });
    }
  }
  const dayAt = DAY_TIMES.includes(dayTime) ? dayTime : '09:00';
  const lead = TASK_LEADS.includes(taskLead) ? taskLead : 10;
  for (const t of db.prepare("SELECT * FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)=?").all(today)) {
    const hasTime = t.due.length > 10;
    const at = new Date(hasTime ? t.due : `${today}T${dayAt}:00`);
    const trigger = at.getTime() - (hasTime ? lead : 0) * 60000;
    const key = `t${t.id}|${today}`;
    if (!fired.has(key) && now.getTime() >= trigger && now.getTime() < (hasTime ? at.getTime() + WINDOW : endOfDay)) {
      fired.add(key);
      const mins = Math.round((at.getTime() - now.getTime()) / 60000);
      out.push({ title: t.title, color: '#2f7f73', icon: '✅',
        sub: !hasTime ? 'Task due today' : mins > 0 ? `Due in ${mins} min · ${t.due.slice(11, 16)}` : `Due now · ${t.due.slice(11, 16)}` });
    }
  }
  return out;
}

/** `taskLead` is a function so a change in Settings applies at once. */
function start(db, notify, taskLead = () => 10, dayTime = () => '09:00') {
  const fired = new Set();
  const tick = () => {
    try { for (const n of check(db(), new Date(), fired, taskLead(), dayTime())) notify(n); }
    catch (err) { console.error('reminder tick failed', err); }
  };
  tick();
  return setInterval(tick, 15000);
}
module.exports = { start, check, TASK_LEADS, DAY_TIMES };
