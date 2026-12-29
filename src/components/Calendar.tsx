import { useCallback, useEffect, useState } from 'react';
import RepeatPicker from './RepeatPicker';
import { Icon } from "./Icons";
import { DatePicker, DateTimeField, Popover, Select } from "./Pickers";
import { db, WRITTEN, Ev, Task, iso, addDays, occurs, onData, dayLabel, toggleTask } from '../api';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLORS = ['#2383e2', '#e03e3e', '#0f7b6c', '#d9730d', '#9065b0', '#64473a'];

export default function Calendar({ initialDay, openDaily }: { initialDay?: string; openDaily: (day: string) => void }) {
  const [anchor, setAnchor] = useState(() => (initialDay ? new Date(initialDay + 'T00:00:00') : new Date()));
  const [notes, setNotes] = useState<Set<string>>(new Set()); // days that have a daily note with something written
  const [dayMenu, setDayMenu] = useState<{ day: string; el: HTMLElement } | null>(null);
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [events, setEvents] = useState<Ev[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [edit, setEdit] = useState<Partial<Ev> | null>(null);
  const [day, setDay] = useState(''); // the day that was clicked to open the editor, so a repeating event can lose just that one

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

  async function saveEv() {
    if (!edit?.title?.trim()) return;
    const e = edit, until = e.repeat ? e.until || '' : '';
    if (e.id) await db.run('UPDATE events SET title=?,start=?,end=?,all_day=?,color=?,reminder=?,repeat=?,until=?,skip=CASE WHEN ? THEN skip ELSE \'\' END WHERE id=?', [e.title, e.start, e.end ?? null, e.all_day ?? 0, e.color, e.reminder ?? 10, e.repeat ?? '', until, e.repeat && e.skip ? 1 : 0, e.id]);
    else await db.run('INSERT INTO events(title,start,end,all_day,color,reminder,repeat,until) VALUES(?,?,?,?,?,?,?,?)', [e.title, e.start, e.end ?? null, e.all_day ?? 0, e.color, e.reminder ?? 10, e.repeat ?? '', until]);
    setEdit(null); load();
  }
  /** Take one day out of a repeating event; when no day is left the event goes too. */
  async function removeDay(id: number) {
    const e = (await db.all('SELECT * FROM events WHERE id=?', [id]))[0] as Ev | undefined;
    if (e) {
      const skip = [...new Set([...(e.skip || '').split(',').filter(Boolean), day])].sort().join(',');
      let left = !e.until;
      for (let d = new Date(e.start.slice(0, 10) + 'T00:00:00'); !left && iso(d) <= e.until!; d = addDays(d, 1)) left = occurs({ ...e, skip }, d);
      if (left) await db.run('UPDATE events SET skip=? WHERE id=?', [skip, id]); else await db.run('DELETE FROM events WHERE id=?', [id]);
    }
    setEdit(null); load();
  }
  const repeats = !!edit?.id && !!events.find(e => e.id === edit.id)?.repeat; // as saved, not as changed in the open editor
  const removed = edit?.repeat && edit.skip ? edit.skip.split(',').length : 0;

  return (
    <div className="doc wide">
      <div className="calhead">
        <h1>{anchor.toLocaleString('default', { month: 'long', year: 'numeric' })}</h1>
        <span className="spacer" />
        <span className="navgrp"><button className="iconbtn" onClick={() => move(-1)}><Icon name="left" /></button>
        <button className="btn" onClick={() => setAnchor(new Date())}>Today</button>
        <button className="iconbtn" onClick={() => move(1)}><Icon name="right" /></button></span>
        <span className="seg" style={{ margin: 0 }}><button className={mode === 'month' ? 'on' : ''} onClick={() => setMode('month')}>Month</button>
        <button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Week</button></span>
        <button className="btn primary" onClick={() => { setDayMenu(null); setEdit({ title: '', start: today + 'T09:00', end: today + 'T10:00', all_day: 0, color: COLORS[0], reminder: 10, repeat: '' }); }}><Icon name="plus" size={15} />Event</button>
      </div>
      <div className="grid head">{DAYS.map(d => <div key={d}>{d}</div>)}</div>
      <div className={'grid cal ' + mode}>
        {cells.map(d => {
          const k = iso(d);
          const evs = events.filter(e => occurs(e, d)).sort((a, b) => a.start.slice(11).localeCompare(b.start.slice(11)));
          const ts = tasks.filter(t => t.status !== 'done' && t.due!.slice(0, 10) === k);
          return (
            <div key={k} className={'cell' + (k === today ? ' today' : '') + (mode === 'month' && d.getMonth() !== anchor.getMonth() ? ' dim' : '')}
              onClick={ev => setDayMenu({ day: k, el: ev.currentTarget })}>
              <div className={'num' + (notes.has(k) ? ' has-note' : '')} title={notes.has(k) ? 'Has a daily note' : undefined}>{d.getDate()}</div>
              {evs.map(e => <div key={e.id} className={'chip' + (e.all_day ? ' allday' : '')} style={{ ["--c" as any]: e.color }} title={e.title} onClick={ev => { ev.stopPropagation(); setDay(k); setEdit(e); }}>
                <span>{e.title}</span>{!e.all_day && <time>{e.start.slice(11, 16)}</time>}</div>)}
              {ts.map(t => <div key={'t' + t.id} className="chip task" title={t.title}><span>{t.title}</span></div>)}
            </div>);
        })}
      </div>
      <p className="muted hint">Click a day to see its tasks (and tick them off), add an event or write its daily note.</p>
      {dayMenu && <Popover anchor={dayMenu.el} onClose={() => setDayMenu(null)}>
        <div className="daymenu">
          <div className="dm-head">{dayLabel(dayMenu.day, false)}</div>
          <div className="mopt" onClick={() => { const k = dayMenu.day; setDayMenu(null); setEdit({ title: '', start: k + 'T09:00', end: k + 'T10:00', all_day: 0, color: COLORS[0], reminder: 10, repeat: '' }); }}><Icon name="plus" size={15} />New event</div>
          <div className="mopt" onClick={() => { const k = dayMenu.day; setDayMenu(null); openDaily(k); }}><Icon name="file" size={15} />{notes.has(dayMenu.day) ? 'Open daily note' : 'Daily note'}</div>
          <DayTasks tasks={tasks.filter(t => t.due!.slice(0, 10) === dayMenu.day)} />
        </div>
      </Popover>}
      {edit && (
        <div className="overlay" onMouseDown={() => setEdit(null)}>
          <div className="modal form" onMouseDown={e => e.stopPropagation()}>
            {edit.ext ? <ExternalEvent ev={edit} onClose={() => setEdit(null)} /> : <>
            <h3>{edit.id ? 'Edit event' : 'New event'}</h3>
            <input autoFocus placeholder="Title" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} />
            <label className="frow"><span>All day</span><input type="checkbox" className="switch" checked={!!edit.all_day} onChange={e => {
              const a = e.target.checked ? 1 : 0, d = (edit.start ?? today).slice(0, 10);
              setEdit({ ...edit, all_day: a, start: a ? d : d + 'T09:00', end: a ? null : d + 'T10:00' });
            }} /></label>
            <div className="frow"><span>Start</span><DateTimeField allDay={!!edit.all_day} value={edit.start ?? today} onChange={v => setEdit({ ...edit, start: v, end: edit.end && edit.end < v ? v : edit.end, until: edit.until && edit.until < v.slice(0, 10) ? v.slice(0, 10) : edit.until })} /></div>
            {!edit.all_day && <div className="frow"><span>End</span><DateTimeField value={edit.end || edit.start || today} onChange={v => setEdit({ ...edit, end: v < (edit.start ?? '') ? edit.start! : v })} /></div>}
            <div className="frow"><span>Repeat</span><RepeatPicker value={edit.repeat ?? ''} onChange={v => setEdit({ ...edit, repeat: v })} /></div>
            {!!edit.repeat && <div className="frow"><span>Ends</span><DatePicker value={edit.until ?? ''} placeholder="Never" onChange={v => { const s = (edit.start ?? today).slice(0, 10); setEdit({ ...edit, until: v && v < s ? s : v }); }} /></div>}
            {removed > 0 && <div className="frow"><span>{removed === 1 ? '1 day removed' : removed + ' days removed'}</span><button className="btn" onClick={() => setEdit({ ...edit, skip: '' })}>Put back</button></div>}
            {repeats && !!edit.repeat && <div className="frow"><span>{dayLabel(day, false)}</span><button className="btn" onClick={() => removeDay(edit.id!)}>Remove only this day</button></div>}
            <div className="frow"><span>Remind</span><Select value={edit.reminder ?? 10} onChange={v => setEdit({ ...edit, reminder: v })}
              options={[-1, 0, 5, 10, 15, 30, 60].map(m => ({ value: m, label: m < 0 ? 'No reminder' : m ? m + ' min before' : 'At start' }))} /></div>
            <div className="colors">{COLORS.map(c => <span key={c} className={edit.color === c ? 'sel' : ''} style={{ background: c }} onClick={() => setEdit({ ...edit, color: c })} />)}</div>
            <div className="addrow">
              {edit.id && <button className="btn danger" onClick={async () => { await db.run('DELETE FROM events WHERE id=?', [edit.id]); setEdit(null); load(); }}>{repeats ? 'Delete all days' : 'Delete'}</button>}
              <span className="spacer" />
              <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn primary" onClick={saveEv}>Save</button>
            </div>
            </>}
          </div>
        </div>)}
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

/** Details of an event synced from Google Calendar (read-only). */
function ExternalEvent({ ev, onClose }: { ev: Partial<Ev>; onClose: () => void }) {
  const start = ev.start ?? '';
  return (<>
    <h3>{ev.title}</h3>
    <p className="muted" style={{ margin: 0 }}>{ev.all_day ? start.slice(0, 10) + ' · all day' : start.replace('T', ' · ') + (ev.end ? ' – ' + ev.end.slice(11, 16) : '')}</p>
    <p className="muted small" style={{ margin: 0 }}>From your Google Calendar. It is read-only here; change it in Google Calendar.</p>
    <div className="addrow"><span className="spacer" /><button className="btn primary" autoFocus onClick={onClose}>Close</button></div>
  </>);
}
