import { useCallback, useEffect, useState } from 'react';
import { db, Ev, Task, iso, occurs, toggleTask, onData, eventColor, eventTime } from '../api';

const hhmm = (e: Ev) => (e.all_day ? 'All day' : e.start.slice(11, 16));

export default function TodayDock({ width, openToday, inline }: { width?: number; openToday: () => void; inline?: boolean /* on the phone's Home, which already shows the date */ }) {
  const [note, setNote] = useState('');
  const [events, setEvents] = useState<Ev[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [now, setNow] = useState(new Date());
  const load = useCallback(async () => {
    const d = new Date(), today = iso(d);
    const evs = (await db.all('SELECT * FROM events') as Ev[]).filter(e => occurs(e, d))
      .sort((a, b) => (a.all_day ? '' : a.start.slice(11)).localeCompare(b.all_day ? '' : b.start.slice(11)));
    setEvents(evs); setNow(d);
    setNote(((await db.all("SELECT text FROM pages WHERE kind='daily' AND day=?", [today]))[0]?.text ?? '').trim());
    setTasks(await db.all("SELECT * FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<=? ORDER BY due, priority DESC", [today]) as Task[]);
  }, []);
  useEffect(() => { load(); const off = onData(load); const t = setInterval(load, 30000); return () => { off(); clearInterval(t); }; }, [load]);

  const mins = (e: Ev) => Math.round((new Date(iso(now) + 'T' + e.start.slice(11, 16) + ':00').getTime() - now.getTime()) / 60000);
  const timed = events.filter(e => /^\d/.test(eventTime(e, iso(now))));
  const upcoming = timed.find(e => mins(e) >= 0);
  const today = iso(now);
  return (
    <aside className={'dock' + (inline ? ' inline' : '')} style={{ width }}>
      <div className="panel">
        {!inline && <><h2>Today</h2>
        <div className="sub">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div></>}
        {upcoming ? (
          <div className="next"><small>Next up</small><b>{upcoming.title}</b>
            <span>{mins(upcoming) === 0 ? 'Starting now' : mins(upcoming) < 60 ? `in ${mins(upcoming)} min` : `in ${Math.floor(mins(upcoming) / 60)} h ${mins(upcoming) % 60} min`}, {hhmm(upcoming)}</span></div>
        ) : <div className="next"><small>Next up</small><b>Nothing more today</b></div>}
        <h4>Schedule</h4>
        <div className="tl">
          {events.length === 0 && <div className="none">No events today.</div>}
          {events.map(e => (
            <div key={e.id} className={'ev' + (timed.includes(e) && mins(e) < -30 ? ' past' : '')}>
              <div className="tm" style={{ ['--c' as any]: eventColor(e) }}>{eventTime(e, today)}</div><div className="nm">{e.title}</div>
            </div>))}
        </div>
        <h4>Daily note</h4>
        <button className="dnote" onClick={openToday}>{note ? <span className="dn-text">{note.slice(0, 90)}</span> : <span className="muted">Write today's note…</span>}</button>
        <h4>Tasks</h4>
        {tasks.length === 0 && <div className="none">No tasks due today.</div>}
        {tasks.map(t => (
          <div key={t.id} className="dt">
            <input type="checkbox" className="chk" aria-label={'Done: ' + t.title} onChange={async () => { await toggleTask(t); load(); }} />
            <span className="grow">{t.title}</span>
            {t.due!.slice(0, 10) < today && <span className="tag late">Overdue</span>}
          </div>))}
      </div>
    </aside>
  );
}
