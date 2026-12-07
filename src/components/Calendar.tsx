import { useCallback, useEffect, useState } from 'react';
import { Icon } from "./Icons";
import { db, Ev, Task, iso, addDays } from '../api';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const COLORS = ['#2383e2', '#e03e3e', '#0f7b6c', '#d9730d', '#9065b0', '#64473a'];

// does a repeating event occur on date d?
function occurs(e: Ev, d: Date): boolean {
  const s = new Date(e.start.slice(0, 10) + 'T00:00:00'), k = iso(d);
  if (e.start.slice(0, 10) === k) return true;
  if (!e.repeat || d < s) return false;
  if (e.repeat === 'daily') return true;
  if (e.repeat === 'weekly') return d.getDay() === s.getDay();
  if (e.repeat === 'monthly') return d.getDate() === s.getDate();
  if (e.repeat === 'yearly') return d.getDate() === s.getDate() && d.getMonth() === s.getMonth();
  return false;
}

export default function Calendar() {
  const [anchor, setAnchor] = useState(new Date());
  const [mode, setMode] = useState<'month' | 'week'>('month');
  const [events, setEvents] = useState<Ev[]>([]);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [edit, setEdit] = useState<Partial<Ev> | null>(null);

  const load = useCallback(async () => {
    setEvents(await db.all('SELECT * FROM events') as Ev[]);
    setTasks(await db.all("SELECT * FROM tasks WHERE due IS NOT NULL AND status!='done'") as Task[]);
  }, []);
  useEffect(() => { load(); }, [load]);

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
    const e = edit;
    if (e.id) await db.run('UPDATE events SET title=?,start=?,end=?,all_day=?,color=?,reminder=?,repeat=? WHERE id=?', [e.title, e.start, e.end ?? null, e.all_day ?? 0, e.color, e.reminder ?? 10, e.repeat ?? '', e.id]);
    else await db.run('INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES(?,?,?,?,?,?,?)', [e.title, e.start, e.end ?? null, e.all_day ?? 0, e.color, e.reminder ?? 10, e.repeat ?? '']);
    setEdit(null); load();
  }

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
        <button className="btn primary" onClick={() => setEdit({ title: '', start: today + 'T09:00', end: today + 'T10:00', all_day: 0, color: COLORS[0], reminder: 10, repeat: '' })}><Icon name="plus" size={15} />Event</button>
      </div>
      <div className="grid head">{DAYS.map(d => <div key={d}>{d}</div>)}</div>
      <div className={'grid cal ' + mode}>
        {cells.map(d => {
          const k = iso(d);
          const evs = events.filter(e => occurs(e, d)).sort((a, b) => a.start.slice(11).localeCompare(b.start.slice(11)));
          const ts = tasks.filter(t => t.due!.slice(0, 10) === k);
          return (
            <div key={k} className={'cell' + (k === today ? ' today' : '') + (mode === 'month' && d.getMonth() !== anchor.getMonth() ? ' dim' : '')}
              onDoubleClick={() => setEdit({ title: '', start: k + 'T09:00', end: k + 'T10:00', all_day: 0, color: COLORS[0], reminder: 10, repeat: '' })}>
              <div className="num">{d.getDate()}</div>
              {evs.map(e => <div key={e.id} className="chip" style={{ ["--c" as any]: e.color }} onClick={() => setEdit(e)}>
                {!e.all_day && e.start.slice(11, 16) + ' '}{e.title}</div>)}
              {ts.map(t => <div key={'t' + t.id} className="chip task">{t.title}</div>)}
            </div>);
        })}
      </div>
      <p className="muted hint">Double-click a day to add an event. Tasks with due dates appear automatically.</p>
      {edit && (
        <div className="overlay" onClick={() => setEdit(null)}>
          <div className="modal form" onClick={e => e.stopPropagation()}>
            <h3>{edit.id ? 'Edit event' : 'New event'}</h3>
            <input autoFocus placeholder="Title" value={edit.title} onChange={e => setEdit({ ...edit, title: e.target.value })} />
            <label><input type="checkbox" checked={!!edit.all_day} onChange={e => {
              const a = e.target.checked ? 1 : 0, d = (edit.start ?? today).slice(0, 10);
              setEdit({ ...edit, all_day: a, start: a ? d : d + 'T09:00', end: a ? null : d + 'T10:00' });
            }} /> All day</label>
            <label>Start <input type={edit.all_day ? 'date' : 'datetime-local'} value={edit.start} onChange={e => setEdit({ ...edit, start: e.target.value })} /></label>
            {!edit.all_day && <label>End <input type="datetime-local" value={edit.end ?? ''} onChange={e => setEdit({ ...edit, end: e.target.value })} /></label>}
            <label>Repeat <select value={edit.repeat} onChange={e => setEdit({ ...edit, repeat: e.target.value })}>
              <option value="">Never</option>{['daily', 'weekly', 'monthly', 'yearly'].map(r => <option key={r}>{r}</option>)}</select></label>
            <label>Remind <select value={edit.reminder} onChange={e => setEdit({ ...edit, reminder: +e.target.value })}>
              {[0, 5, 10, 15, 30, 60].map(m => <option key={m} value={m}>{m ? m + ' min before' : 'At start'}</option>)}</select></label>
            <div className="colors">{COLORS.map(c => <span key={c} className={edit.color === c ? 'sel' : ''} style={{ background: c }} onClick={() => setEdit({ ...edit, color: c })} />)}</div>
            <div className="addrow">
              {edit.id && <button className="btn danger" onClick={async () => { await db.run('DELETE FROM events WHERE id=?', [edit.id]); setEdit(null); load(); }}>Delete</button>}
              <span className="spacer" />
              <button className="btn" onClick={() => setEdit(null)}>Cancel</button>
              <button className="btn primary" onClick={saveEv}>Save</button>
            </div>
          </div>
        </div>)}
    </div>
  );
}
