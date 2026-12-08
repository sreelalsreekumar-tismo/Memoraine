// Background reminder scheduler: runs in the main process so it works while the window is hidden.
const fired = new Set();
const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

function occursToday(e, d) {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00');
  if (e.start.slice(0, 10) === iso(d)) return true;
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  if (e.repeat === 'monthly') return d.getDate() === s.getDate();
  if (e.repeat === 'yearly') return d.getDate() === s.getDate() && d.getMonth() === s.getMonth();
  return false;
}

function start(db, notify) {
  const WINDOW = 5 * 60000; // still fire if we are up to 5 min late (e.g. after wake from sleep)
  const tick = () => {
    try {
      const now = new Date(), today = iso(now);
      for (const k of fired) if (!k.endsWith(today)) fired.delete(k); // forget old days
      for (const e of db().prepare('SELECT * FROM events').all()) {
        if (!occursToday(e, now)) continue;
        const time = e.all_day ? '09:00' : (e.start.slice(11, 16) || '09:00');
        const at = new Date(`${today}T${time}:00`);
        const trigger = at.getTime() - (e.all_day ? 0 : e.reminder) * 60000;
        const key = `${e.ext ? 'x' + e.title + e.start : 'e' + e.id}|${today}`; // synced events get new ids on every sync
        if (!fired.has(key) && now.getTime() >= trigger && now.getTime() < at.getTime() + WINDOW) {
          fired.add(key);
          const mins = Math.round((at.getTime() - now.getTime()) / 60000);
          notify({ title: e.title, color: e.color, icon: '📅',
            sub: e.all_day ? 'Today · all day' : mins > 0 ? `Starts in ${mins} min · ${time}` : `Starting now · ${time}` });
        }
      }
      for (const t of db().prepare("SELECT * FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)=?").all(today)) {
        const hasTime = t.due.length > 10;
        const at = new Date(hasTime ? t.due : `${today}T09:00:00`);
        const key = `t${t.id}|${today}`;
        if (!fired.has(key) && now.getTime() >= at.getTime() && now.getTime() < at.getTime() + WINDOW) {
          fired.add(key);
          notify({ title: t.title, color: '#2f7f73', icon: '✅', sub: 'Task due' + (hasTime ? ' · ' + t.due.slice(11, 16) : ' today') });
        }
      }
    } catch (err) { console.error('reminder tick failed', err); }
  };
  tick();
  return setInterval(tick, 15000);
}
module.exports = { start };
