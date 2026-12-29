import { useCallback, useEffect, useRef, useState } from 'react';
import { db, Nudge, onData } from '../api';
import { Icon } from './Icons';
import { Select, timeOptions } from './Pickers';
import RepeatPicker, { repeatLabel } from './RepeatPicker';
import { useEscape } from './useEscape';

const ICONS = ['🔔', '🍎', '🍽️', '💧', '☕', '💊', '🚶', '🧘', '👀', '🌙'];
const timesOf = (n: { times: string }) => n.times.split(',').filter(Boolean);
const clock = (h: number, m: number) => String(h).padStart(2, '0') + ':' + String(m).padStart(2, '0');
/** Every `step` hours from one time up to and including another. */
const everyFew = (from: string, to: string, step: number) => { const at = (t: string) => +t.slice(0, 2) * 60 + +t.slice(3), out: string[] = []; for (let m = at(from); m <= at(to); m += step * 60) out.push(clock(Math.floor(m / 60), m % 60)); return out; };
const summary = (n: Nudge) => { const t = timesOf(n); return (t.length > 4 ? t.slice(0, 3).join(', ') + ` +${t.length - 3} more` : t.join(', ')) + ' · ' + (n.repeat === 'daily' ? 'every day' : repeatLabel(n.repeat)); };

/** Pop-ups at fixed times (snacks, water) that need no ticking off: a section above the tasks that folds away. */
export default function Nudges() {
  const [list, setList] = useState<Nudge[]>([]);
  const [open, setOpenState] = useState(() => localStorage.getItem('memoraine.nudgesOpen') !== 'false');
  const setOpen = (v: boolean) => { setOpenState(v); localStorage.setItem('memoraine.nudgesOpen', String(v)); };
  const [edit, setEdit] = useState<Partial<Nudge> | null>(null);
  const [popups, setPopups] = useState(true);
  const load = useCallback(async () => { setList(await db.all('SELECT * FROM nudges ORDER BY times, id') as Nudge[]); setPopups((await db.settings.get()).popups); }, []);
  useEffect(() => { load(); return onData(load); }, [load]);
  const closeEditor = useCallback(() => setEdit(null), []);
  const on = list.filter(n => n.active === 1).length;
  return (
    <section className="nudges" aria-label="Nudges">
      <div className="nhead">
        <button className="nfold" aria-expanded={open} onClick={() => setOpen(!open)}><span className={'chev' + (open ? ' open' : '')}><Icon name="chevron" size={14} /></span><b>Nudges</b>
          <span className="muted small">{list.length === 0 ? 'pop-ups with nothing to tick off' : on === list.length ? list.length : `${on} of ${list.length} on`}</span></button>
        <button className="btn ghost" onClick={() => { setOpen(true); setEdit({ title: '', icon: ICONS[0], times: '', repeat: 'daily' }); }}><Icon name="plus" size={14} />New nudge</button>
      </div>
      {open && list.length > 0 && !popups && <p className="small err">Pop-up reminders are turned off in Settings, so nudges stay quiet.</p>}
      {open && list.length === 0 && <p className="muted small nempty">For snacks, water or a break: a small reminder at the times you choose, and nothing to mark as done.</p>}
      {open && list.map(n => (
        <div key={n.id} className={'nudge' + (n.active === 1 ? '' : ' off')}>
          <button className="nedit" title="Click to edit" onClick={() => setEdit(n)}><span className="emoji">{n.icon || '🔔'}</span>
            <span className="grow"><span className="nname">{n.title}</span><small>{summary(n)}</small></span></button>
          <input type="checkbox" className="switch" aria-label={`${n.title} on or off`} checked={n.active === 1} onChange={e => db.run('UPDATE nudges SET active=? WHERE id=?', [e.target.checked ? 1 : 0, n.id])} />
        </div>))}
      {edit && <NudgeEditor nudge={edit} close={closeEditor} />}
    </section>
  );
}

function NudgeEditor({ nudge, close }: { nudge: Partial<Nudge>; close: () => void }) {
  const [title, setTitle] = useState(nudge.title ?? ''), [icon, setIcon] = useState(nudge.icon || ICONS[0]), [repeat, setRepeat] = useState(nudge.repeat ?? 'daily');
  const [times, setTimes] = useState<string[]>(timesOf({ times: nudge.times ?? '' }));
  const [from, setFrom] = useState('09:00'), [to, setTo] = useState('18:00'), [step, setStep] = useState(2);
  const busy = useRef(false);
  const add = (more: string[]) => setTimes(t => [...new Set([...t, ...more])].sort());
  const missing = !title.trim() ? 'Give it a name' : !times.length ? 'Add at least one time' : repeat === 'days:' ? 'Choose at least one day' : '', ready = !missing;
  useEscape(close);
  async function save() {
    if (!ready || busy.current) return;
    busy.current = true; // a double click must not add it twice
    const row = [title.trim(), icon, times.join(','), repeat];
    const kept = nudge.id && (await db.run('UPDATE nudges SET title=?,icon=?,times=?,repeat=? WHERE id=?', [...row, nudge.id])).changes; // deleted elsewhere in the meantime: add it again
    if (!kept) await db.run('INSERT INTO nudges(title,icon,times,repeat) VALUES(?,?,?,?)', row);
    close();
  }
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal form nudgedlg" onMouseDown={e => e.stopPropagation()}>
        <h3>{nudge.id ? 'Edit nudge' : 'New nudge'}</h3>
        <input autoFocus placeholder="What for? Snacks, water, a short walk…" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && save()} />
        <div className="nicons" role="group" aria-label="Icon">{(ICONS.includes(icon) ? ICONS : [icon, ...ICONS]).map(i => <button type="button" key={i} className={i === icon ? 'on' : ''} aria-pressed={i === icon} aria-label={'Icon ' + i} onClick={() => setIcon(i)}>{i}</button>)}</div>
        <div className="frow"><span>Days</span><RepeatPicker value={repeat} onChange={setRepeat} daysOnly /></div>
        <div className="frow"><span>Times</span><Select value="" placeholder="Add a time" openAt="08:00" options={timeOptions().filter(o => !times.includes(o.value))} onChange={t => add([t])} /></div>
        {times.length > 0 && <div className="ntimes">{times.map(t => <span key={t} className="tag">{t}<button type="button" aria-label={'Remove ' + t} onClick={() => setTimes(times.filter(x => x !== t))}><Icon name="x" size={12} /></button></span>)}
          {times.length > 1 && <button type="button" className="btn ghost" onClick={() => setTimes([])}>Clear</button>}</div>}
        <div className="nevery"><span>Or every</span><Select value={step} options={[1, 2, 3, 4].map(h => ({ value: h, label: h === 1 ? 'hour' : h + ' hours' }))} onChange={setStep} />
          <span>from</span><Select value={from} options={timeOptions(from)} onChange={setFrom} /><span>to</span><Select value={to} options={timeOptions(to)} onChange={setTo} />
          <button type="button" className="btn" disabled={to < from} onClick={() => add(everyFew(from, to, step))}>Add times</button></div>
        <div className="addrow">
          {nudge.id && <button className="btn danger" onClick={async () => { await db.run('DELETE FROM nudges WHERE id=?', [nudge.id]); close(); }}>Delete</button>}
          <span className="spacer" />
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" disabled={!ready} title={missing || undefined} onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}
