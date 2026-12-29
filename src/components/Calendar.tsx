import { useCallback, useEffect, useState } from 'react';
import EventEditor, { newEvent } from './EventEditor';
import { Icon } from "./Icons";
import { Popover } from "./Pickers";
import { db, WRITTEN, Ev, Task, iso, addDays, occurs, onData, dayLabel, toggleTask, eventColor, eventTime } from '../api';

const SHOW = 5; // items in a day of the month before the rest becomes "+3 more" (the day menu lists them all)
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export default function Calendar({ initialDay, openDaily }: { initialDay?: string; openDaily: (day: string) => void }) {
  const [anchor, setAnchor] = useState(() => (initialDay ? new Date(initialDay + 'T00:00:00') : new Date()));
  const [notes, setNotes] = useState<Set<string>>(new Set()); // days that have a daily note with something written
  const [dayMenu, setDayMenu] = useState<{ day: string; el: HTMLElement } | null>(null);
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [events, setEvents] = useState<Ev[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [jump, setJump] = useState(0); // Today was pressed: bring today into view
  useEffect(() => { if (jump) document.querySelector('.cell.today')?.scrollIntoView({ block: 'nearest' }); }, [jump]);
  const [editing, setEditing] = useState<{ event: Partial<Ev>; day: string } | null>(null);

  const load = useCallback(async () => {
    setEvents(await db.all('SELECT * FROM events') as Ev[]);
    setTasks(await db.all('SELECT * FROM tasks WHERE due IS NOT NULL ORDER BY due, id') as Task[]); // finished ones too: the day panel lists them
    setNotes(new Set((await db.all("SELECT day FROM pages WHERE kind='daily' AND trashed=0 AND " + WRITTEN)).map(r => r.day as string)));
  }, []);
  useEffect(() => { load(); return onData(load); }, [load]);

  const first = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const startMonth = addDays(first, -((first.getDay() + 6) % 7));
  const startWeek = addDays(anchor, -((anchor.getDay() + 6) % 7));
  const start = mode === 'month' ? startMonth : startWeek;
  const count = mode === 'month' ? 42 : 7;
  const cells = Array.from({ length: count }, (_, i) => addDays(start, i));
  const move = (n: number) => mode === 'month' ? setAnchor(new Date(anchor.getFullYear(), anchor.getMonth() + n, 1)) : setAnchor(addDays(anchor, 7 * n));
  const today = iso(new Date());

  const open = (e: Partial<Ev>, day: string) => { setDayMenu(null); setEditing({ event: e, day }); };
  const closeEditor = useCallback(() => setEditing(null), []);
  const eventsOn = (d: Date) => events.filter(e => occurs(e, d)).sort((a, b) => a.start.slice(11).localeCompare(b.start.slice(11)));

  return (
    <div className="doc wide">
      <div className="calhead">
        <h1>{anchor.toLocaleString('default', { month: 'long', year: 'numeric' })}</h1>
        <span className="spacer" />
        <span className="navgrp"><button className="iconbtn" aria-label="Previous" title={mode === 'month' ? 'Previous month' : 'Previous week'} onClick={() => move(-1)}><Icon name="left" /></button>
        <button className="btn" onClick={() => { setAnchor(new Date()); setJump(jump + 1); }}>Today</button>
        <button className="iconbtn" aria-label="Next" title={mode === 'month' ? 'Next month' : 'Next week'} onClick={() => move(1)}><Icon name="right" /></button></span>
        <span className="seg" style={{ margin: 0 }}><button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>Month</button>
        <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Week</button></span>
        <button className="btn primary" onClick={() => open(newEvent(today), today)}><Icon name="plus" size={15} />Event</button>
      </div>
      <div className="grid head">{DAYS.map(d => <div key={d}>{d}</div>)}</div>
      <div className={'grid cal ' + mode}>
        {cells.map(d => {
          const k = iso(d);
          const evs = eventsOn(d);
          const ts = tasks.filter(t => t.status !== 'done' && t.due!.slice(0, 10) === k);
          const all = evs.length + ts.length, room = mode === 'week' || all <= SHOW ? all : SHOW - 1;
          return (
            <div key={k} data-day={DAYS[(d.getDay() + 6) % 7]} className={'cell' + (k === today ? ' today' : '') + (mode === 'month' && d.getMonth() !== anchor.getMonth() ? ' dim' : '')}
              onClick={ev => setDayMenu({ day: k, el: ev.currentTarget })}>
              <div className={'num' + (notes.has(k) ? ' has-note' : '')} title={notes.has(k) ? 'Has a daily note' : undefined}>{d.getDate()}</div>
              {evs.slice(0, room).map(e => <div key={e.id} className={'chip' + (e.all_day ? ' allday' : '')} style={{ ["--c" as any]: eventColor(e) }} title={e.title} onClick={ev => { ev.stopPropagation(); open(e, k); }}>
                <span>{e.title}</span>{!e.all_day && <time>{eventTime(e, k)}</time>}</div>)}
              {ts.slice(0, Math.max(0, room - evs.length)).map(t => <div key={'t' + t.id} className="chip task" title={t.title}><span>{t.title}</span></div>)}
              {all > room && <div className="more">+{all - room} more</div>}
            </div>);
        })}
      </div>
      <p className="muted hint">{(window as any).__mobile ? 'Tap' : 'Click'} a day to see its events and tasks (and tick them off), add an event or write its daily note.</p>
      {dayMenu && <Popover anchor={dayMenu.el} onClose={() => setDayMenu(null)}>
        <div className="daymenu">
          <div className="dm-head">{dayLabel(dayMenu.day, false)}</div>
          <div className="mopt" onClick={() => open(newEvent(dayMenu.day), dayMenu.day)}><Icon name="plus" size={15} />New event</div>
          <div className="mopt" onClick={() => { const k = dayMenu.day; setDayMenu(null); openDaily(k); }}><Icon name="file" size={15} />{notes.has(dayMenu.day) ? 'Open daily note' : 'Daily note'}</div>
          {eventsOn(new Date(dayMenu.day + 'T00:00:00')).map(e => <button key={e.id} className="mopt dm-event" style={{ ['--c' as any]: eventColor(e) }} onClick={() => open(e, dayMenu.day)}><time>{eventTime(e, dayMenu.day)}</time><span className="grow">{e.title}</span></button>)}
          <DayTasks tasks={tasks.filter(t => t.due!.slice(0, 10) === dayMenu.day)} />
        </div>
      </Popover>}
      {editing && <EventEditor event={editing.event} day={editing.day} close={closeEditor} />}
    </div>
  );
}

/** The tasks due on one day, open ones first and finished ones struck through; the circle ticks or unticks them. */
function DayTasks({ tasks }: { tasks: Task[] }) {
  const done = tasks.filter(t => t.status === 'done').length;
  const sorted = [...tasks].sort((a, b) => Number(a.status === 'done') - Number(b.status === 'done') || (a.due ?? '').localeCompare(b.due ?? ''));
  return (
    <div className="dm-tasks">
      <div className="dm-head">{tasks.length ? `Tasks · ${done} of ${tasks.length} done` : 'Tasks'}</div>
      {!tasks.length && <div className="dm-empty">No tasks due this day.</div>}
      {sorted.map(t => (
        <label key={t.id} className={'dm-task' + (t.status === 'done' ? ' done' : '')}>
          <input type="checkbox" className="chk" checked={t.status === 'done'} onChange={() => toggleTask(t)} />
          <span className="grow">{t.title}</span>
          {t.due!.length > 10 && <small>{t.due!.slice(11, 16)}</small>}
        </label>))}
    </div>);
}
