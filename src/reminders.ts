import { db, Ev, Task, iso } from './api';

const fired = new Set<string>();
export function startReminders() {
  if (typeof Notification !== 'undefined' && Notification.permission === 'default') Notification.requestPermission();
  const tick = async () => {
    const now = new Date();
    const events = await db.all('SELECT * FROM events WHERE all_day=0 AND repeat=\'\' AND start LIKE ?', [iso(now) + '%']) as Ev[];
    for (const e of events) {
      const when = new Date(e.start).getTime() - e.reminder * 60000;
      const key = 'e' + e.id + e.start;
      if (!fired.has(key) && now.getTime() >= when && now.getTime() < new Date(e.start).getTime() + 60000) {
        fired.add(key); new Notification('📅 ' + e.title, { body: `Starts at ${e.start.slice(11, 16)}` });
      }
    }
    const tasks = await db.all("SELECT * FROM tasks WHERE status!='done' AND due LIKE ? AND length(due)>10", [iso(now) + '%']) as Task[];
    for (const t of tasks) {
      const key = 't' + t.id + t.due;
      if (!fired.has(key) && now.getTime() >= new Date(t.due!).getTime()) { fired.add(key); new Notification('✅ ' + t.title, { body: 'Task is due' }); }
    }
  };
  tick(); setInterval(tick, 30000);
}
