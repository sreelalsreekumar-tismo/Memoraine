import { Join } from './Join';
import { useCallback, useEffect, useState } from 'react';
import { db, Ev, Task, iso, occurs, toggleTask, onData, eventTime, shortDay, canJoin } from '../api';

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

  const today = iso(now), clock = now.getHours() * 60 + now.getMinutes();
  const at = (s: string) => +s.slice(11, 13) * 60 + +s.slice(14, 16);
  const timed = events.filter(e => /^\d/.test(eventTime(e, today)));
  /** When it ends, in minutes of today: past midnight counts as later than anything today; an event without an end gets half an hour. */
  const ends = (e: Ev) => !e.end ? at(e.start) + 30 : e.end.slice(0, 10) > e.start.slice(0, 10) ? 1440 : at(e.end);
  const next = timed.find(e => at(e.start) > clock);
  const span = (m: number) => m < 60 ? `${m} min` : `${Math.floor(m / 60)} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const over = (e: Ev) => at(e.start) < clock && clock >= ends(e), isOn = (e: Ev) => at(e.start) <= clock && !over(e);
  const main = timed.find(isOn) ?? next; // the one row that stands out: what is on now, else what comes next
  const until = (e: Ev) => e.end && e.end.slice(0, 16) > e.start.slice(0, 16) ? (over(e) ? 'ended ' : 'ends ') + (e.end.slice(0, 10) > e.start.slice(0, 10) && !e.repeat ? shortDay(e.end.slice(0, 10), today) + ', ' : '') + e.end.slice(11, 16) : '';
  /** The line under an event's name: what is on now, how long until the next one, and when each ends. */
  const about = (e: Ev) => {
    if (!timed.includes(e)) return '';
    const state = isOn(e) ? 'Now' : e === next ? 'Starts in ' + span(at(e.start) - clock) : '';
    const t = [state, until(e)].filter(Boolean).join(', '); return t && t[0].toUpperCase() + t.slice(1);
  };
  return (
    <aside className={'dock' + (inline ? ' inline' : '')} style={{ width }}>
      <div className="panel">
        {!inline && <><h2>Today</h2>
        <div className="sub">{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div></>}
        <h4>Schedule{events.length > 0 && <small>{events.length}</small>}</h4>
        <div className="tl">
          {events.length === 0 && <div className="none">No events today.</div>}
          {events.map(e => (
            <div key={e.id} className={'ev' + (e === main ? ' next' : timed.includes(e) && over(e) ? ' past' : '')}>
              <div className="tm">{eventTime(e, today)}</div><div className="nm">{e.title}{about(e) && <small>{about(e)}</small>}</div>
              {(e === main || !timed.includes(e) || isOn(e)) && canJoin(e, now) && <Join ev={e} />}
            </div>))}
        </div>
        <h4>Tasks{tasks.length > 0 && <small>{tasks.length}</small>}</h4>
        {tasks.length === 0 && <div className="none">No tasks due today.</div>}
        {tasks.map(t => (
          <div key={t.id} className="dt">
            <input type="checkbox" className="chk" aria-label={'Done: ' + t.title} onChange={async () => { await toggleTask(t); load(); }} />
            <span className="grow">{t.title}{t.due!.slice(0, 10) < today ? <small className="late">Overdue since {shortDay(t.due!.slice(0, 10), today)}</small> : t.due!.length > 10 && <small>Due at {t.due!.slice(11, 16)}</small>}</span>
          </div>))}
        <h4>Daily note</h4>
        <button className="dnote" onClick={openToday}>{note ? <span className="dn-text">{note.slice(0, 90)}</span> : <span className="muted">Write today's note…</span>}</button>
      </div>
    </aside>
  );
}
