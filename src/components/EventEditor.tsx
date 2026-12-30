import { useRef, useState } from 'react';
import RepeatPicker from './RepeatPicker';
import { DatePicker, DateTimeField, Select } from './Pickers';
import { useEscape } from './useEscape';
import Confirm from './Confirm';
import { Join } from './Join';
import { Leaf } from './Leaf';
import { db, Ev, iso, dayLabel, eventColor, hasDays, STANDARD_COLOR, canJoin } from '../api';

const COLORS = [STANDARD_COLOR, '#e03e3e', '#3f7fc4', '#d9730d', '#9065b0', '#64473a'];
const NAMES = ['Standard', 'Red', 'Blue', 'Orange', 'Purple', 'Brown'];
const REMIND = [-1, 0, 5, 10, 15, 30, 60].map(m => ({ value: m, label: m < 0 ? 'No reminder' : m ? m + ' min before' : 'At start' }));
const daysIn = (skip?: string) => (skip || '').split(',').filter(Boolean);

/** The end that keeps an event as long as it was when its start moves. (Read as UTC, so a clock change in between does not count.) */
const movedEnd = (end: string, from: string, to: string) => { const at = (v: string) => Date.parse(v.slice(0, 16) + ':00Z'), t = at(end) + at(to) - at(from); return Number.isNaN(t) ? to : new Date(t).toISOString().slice(0, 16); };

/** A new event on a day, from 9 to 10. */
export const newEvent = (day: string): Partial<Ev> => ({ title: '', start: day + 'T09:00', end: day + 'T10:00', all_day: 0, color: STANDARD_COLOR, reminder: 10, repeat: '' });

/** Add or change an event. day: the day that was clicked, so a repeating event can lose just that one. */
export default function EventEditor({ event, day, close }: { event: Partial<Ev>; day: string; close: () => void }) {
  const [edit, setEdit] = useState(event), [putBack, setPutBack] = useState(false), [error, setError] = useState(''), [asking, setAsking] = useState(false);
  const busy = useRef(false);
  const set = (change: Partial<Ev>) => { setEdit({ ...edit, ...change }); setError(''); };
  useEscape(asking ? undefined : close); // the question has its own Escape
  const start = edit.start ?? iso(new Date()), startDay = start.slice(0, 10), repeats = !!event.id && !!event.repeat; // repeats: as saved, not as changed here
  const removed = edit.repeat && !putBack ? daysIn(event.skip).length : 0;

  /**
   * Save the form; with `without`, that one day also goes from a repeating event. Claude or another device can change the event while it is open here,
   * so only the fields that were changed in this form are written over what is there now.
   */
  async function save(without?: string) {
    if (!edit.title?.trim() || busy.current) return;
    busy.current = true; // a double click or a second Enter must not save twice
    try { const problem = await write(without); if (problem) setError(problem); else close(); } finally { busy.current = false; }
  }
  /** Returns what is wrong, or nothing when it is saved. */
  async function write(without?: string): Promise<string | void> {
    const now = event.id ? (await db.all('SELECT * FROM events WHERE id=?', [event.id]))[0] as Ev | undefined : undefined;
    if (event.id && !now) return 'This event was deleted in the meantime, by Claude or on another device.';
    const changed = (...keys: (keyof Ev)[]) => keys.some(k => (edit[k] ?? '') !== (event[k] ?? ''));
    const e = { ...edit, ...now, end: now?.end ?? null } as Ev;
    if (!now || changed('start', 'end', 'all_day')) Object.assign(e, { start, end: edit.end ?? null, all_day: edit.all_day ?? 0 });
    for (const k of ['title', 'color', 'reminder', 'repeat', 'until'] as const) if (!now || changed(k)) (e as any)[k] = edit[k];
    e.title = e.title.trim(); e.reminder ??= 10; e.repeat ??= ''; e.until = e.repeat && e.until ? (e.until < e.start.slice(0, 10) ? e.start.slice(0, 10) : e.until) : '';
    const back = putBack ? daysIn(event.skip) : [];
    e.skip = e.repeat ? daysIn(now?.skip).filter(d => !back.includes(d)).join(',') : '';
    if (e.repeat === 'days:') return 'Choose at least one day of the week.';
    if (!hasDays(e)) return 'No day is left with this end date. Choose a later one, or put the removed days back.';
    if (without && e.repeat) {
      e.skip = [...new Set([...daysIn(e.skip), without])].sort().join(',');
      if (!hasDays(e)) { await db.run('DELETE FROM events WHERE id=?', [event.id]); return; } // that was its last day
    }
    const row = [e.title, e.start, e.end, e.all_day, e.color, e.reminder, e.repeat, e.until, e.skip];
    if (now) await db.run('UPDATE events SET title=?,start=?,end=?,all_day=?,color=?,reminder=?,repeat=?,until=?,skip=? WHERE id=?', [...row, now.id]);
    else await db.run('INSERT INTO events(title,start,end,all_day,color,reminder,repeat,until,skip) VALUES(?,?,?,?,?,?,?,?,?)', row);
  }
  const remove = async () => { await db.run('DELETE FROM events WHERE id=?', [event.id]); close(); };
  if (asking) return <Confirm title="Delete all days?" message={`“${event.title}” and all its days will be deleted. To lose just one day, use “Remove only this day”.`} confirmLabel="Delete all days" onConfirm={remove} onCancel={() => setAsking(false)} />;
  const colors = !edit.color || COLORS.includes(edit.color) ? COLORS : [...COLORS, edit.color]; // a colour from an earlier version stays available

  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal form leafed" onMouseDown={e => e.stopPropagation()}>
        <Leaf day={startDay} time={edit.all_day ? 'All day' : start.slice(11, 16)} end={!edit.all_day && edit.end ? edit.end.slice(11, 16) : ''} />
        <div className="fbody">
        {event.ext ? <ExternalEvent ev={event} onClose={close} /> : <>
          <h3>{event.id ? 'Edit event' : 'New event'}</h3>
          <input className="ftitle" autoFocus placeholder="Title" value={edit.title} onChange={e => set({ title: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()} />
          <label className="frow"><span>All day</span><input type="checkbox" className="switch" checked={!!edit.all_day}
            onChange={e => set(e.target.checked ? { all_day: 1, start: startDay, end: null } : { all_day: 0, start: startDay + 'T09:00', end: startDay + 'T10:00' })} /></label>
          <div className="frow"><span>Start</span><DateTimeField allDay={!!edit.all_day} value={start}
            onChange={v => set({ start: v, end: edit.end && !edit.all_day ? movedEnd(edit.end, start, v) : edit.end })} /></div>
          {!edit.all_day && <div className="frow"><span>End</span><DateTimeField value={edit.end || start} onChange={v => set({ end: v < start ? start : v })} /></div>}
          <div className="frow"><span>Repeat</span><RepeatPicker value={edit.repeat ?? ''} onChange={v => set({ repeat: v })} /></div>
          {!!edit.repeat && <div className="frow"><span>Repeat until</span><DatePicker value={edit.until ?? ''} placeholder="No end date" onChange={v => set({ until: v && v < startDay ? startDay : v })} /></div>}
          {removed > 0 && <div className="frow"><span>{removed === 1 ? '1 day removed' : removed + ' days removed'}</span><button className="btn" onClick={() => { setPutBack(true); setError(''); }}>Put back</button></div>}
          {repeats && !!edit.repeat && <div className="frow"><span>{dayLabel(day, false)}</span><button className="btn" onClick={() => save(day)}>Remove only this day</button></div>}
          <div className="frow"><span>Remind</span><Select value={edit.reminder ?? 10} onChange={v => set({ reminder: v })} options={REMIND} /></div>
          <div className="frow"><span>Colour</span><div className="colors" role="group" aria-label="Colour">{colors.map(c => { const name = NAMES[COLORS.indexOf(c)] ?? 'Own colour'; return <button type="button" key={c} className={edit.color === c ? 'sel' : ''} title={name} aria-label={name} aria-pressed={edit.color === c} style={{ background: eventColor({ color: c }) }} onClick={() => set({ color: c })} />; })}</div></div>
          {error && <p className="small err" role="alert" style={{ margin: 0 }}>{error}</p>}
          <div className="addrow">
            {event.id && <button className="btn danger" onClick={() => (repeats ? setAsking(true) : remove())}>{repeats ? 'Delete all days' : 'Delete'}</button>}
            <span className="spacer" />
            <button className="btn" onClick={close}>Cancel</button>
            <button className="btn primary" disabled={!edit.title?.trim()} title={edit.title?.trim() ? undefined : 'Give it a title'} onClick={() => save()}>Save</button>
          </div>
        </>}
        </div>
      </div>
    </div>
  );
}

/** Details of an event synced from Google Calendar (read-only). */
function ExternalEvent({ ev, onClose }: { ev: Partial<Ev>; onClose: () => void }) {
  const start = ev.start ?? '';
  return (<>
    <h3 className="gtitle">{ev.title}</h3>
    <p style={{ margin: '12px 0 4px' }}>{dayLabel(start.slice(0, 10))}, {ev.all_day ? 'all day' : start.slice(11, 16) + (ev.end ? ' to ' + ev.end.slice(11, 16) : '')}</p>
    <p className="muted small" style={{ margin: 0 }}>From your Google Calendar. It is read-only here; change it in Google Calendar.</p>
    <div className="addrow"><span className="spacer" /><button className={canJoin(ev) ? 'btn' : 'btn primary'} autoFocus onClick={onClose}>Close</button>{canJoin(ev) && <Join ev={ev} long />}</div>
  </>);
}
