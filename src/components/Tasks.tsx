import { useCallback, useEffect, useRef, useState } from 'react';
import { db, Task, iso, toggleTask, onData, queueNext, emitData } from '../api';
import { timeBlock, spentLabel } from '../timeblock';
import { Icon } from './Icons';
import { DatePicker, Select, timeOptions } from './Pickers';
import { parseQuickTask } from '../nlp';

const timeLabel = (t: string) => { const [h, m] = t.split(':').map(Number); return `${h % 12 || 12}${m ? ':' + String(m).padStart(2, '0') : ''} ${h < 12 ? 'AM' : 'PM'}`; };
const PRI = ['None', 'Low', 'Medium', 'High'];
const COLS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
const TABS = [['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['done', 'Done']] as const;
const PRI_OPTS = [{ value: 0, label: 'No priority' }, { value: 1, label: 'Low priority' }, { value: 2, label: 'Medium priority' }, { value: 3, label: 'High priority' }];
const REPEAT_OPTS = [{ value: '', label: 'No repeat' }, { value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }];
const STATUS_OPTS = COLS.map(([value, label]) => ({ value, label }));

/** Wrap the matching part of text in <mark>. */
function hl(text: string, q: string) {
  const i = q ? text.toLowerCase().indexOf(q) : -1;
  return i < 0 ? text : <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}

export default function Tasks({ initialQuery = '' }: { initialQuery?: string }) {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState(''); const [due, setDue] = useState(''); const [time, setTime] = useState(''); const [pri, setPri] = useState(0); const [rep, setRep] = useState('');
  const [filter, setFilter] = useState<'all' | 'today' | 'upcoming' | 'done'>('today'); // the page opens on Today
  const [mode, setModeState] = useState<'list' | 'board'>(() => { try { return localStorage.getItem('memoraine.tasksView') === 'board' ? 'board' : 'list'; } catch { return 'list'; } });
  const setMode = (m: 'list' | 'board') => { setModeState(m); try { localStorage.setItem('memoraine.tasksView', m); } catch { /* storage unavailable: just do not remember */ } };
  const [over, setOver] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    // not Ctrl+Shift+F: that is Focus mode
    const k = (e: KeyboardEvent) => { if ((e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'f') { e.preventDefault(); searchRef.current?.focus(); searchRef.current?.select(); } };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, []);
  const load = useCallback(async () => setTasks(await db.all('SELECT * FROM tasks ORDER BY due IS NULL, due, priority DESC, id') as Task[]), []);
  useEffect(() => { load(); return onData(load); }, [load]);
  const today = iso(new Date());

  /** What the typed words mean (date, time, priority, repeat). The boxes next to the title win when you filled them in. */
  const quick = parseQuickTask(title);
  const plan = { title: quick.title || title.trim(), due: due || quick.due, time: due ? time : (time || quick.time), pri: pri || quick.priority, rep: rep || quick.repeat };
  const heard = [plan.due && !due ? new Date(plan.due + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) + (plan.time && !time ? ' ' + timeLabel(plan.time) : '') : '',
    pri ? '' : quick.priority ? PRI[quick.priority] + ' priority' : '', rep ? '' : quick.repeat ? 'Repeats ' + quick.repeat : ''].filter(Boolean);
  async function add() {
    if (!title.trim()) return;
    const { due: d, time: tm, pri: pr, rep: rp } = plan;
    await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [plan.title, d ? d + (tm ? 'T' + tm : '') : null, pr, rp]);
    // show the new task: if the tab you are on would hide it, move to the one that lists it
    const where = !d ? 'all' : d <= today ? 'today' : 'upcoming';
    if (filter !== 'all' && filter !== where) setFilter(where);
    setTitle(''); setDue(''); setTime(''); setPri(0); setRep('');
  }
  const toggle = (t: Task) => toggleTask(t);
  // a search looks through every task (open and done); without one the tabs filter as usual
  const q = query.trim().toLowerCase();
  const match = (t: Task) => !q || t.title.toLowerCase().includes(q) || (t.notes ?? '').toLowerCase().includes(q);
  const shown = q ? tasks.filter(match) : tasks.filter(t =>
    // (the board needs the Done column too)
    filter === 'all' ? mode === 'board' || t.status !== 'done' :
    filter === 'done' ? t.status === 'done' :
    // Today = what is overdue or due today, plus what you already finished that was due today
    filter === 'today' ? !!t.due && (t.status === 'done' ? t.due.slice(0, 10) === today : t.due.slice(0, 10) <= today) :
    t.status !== 'done' && !!t.due && t.due.slice(0, 10) > today);
  const open = tasks.filter(t => t.status !== 'done').length;

  const card = (t: Task) => {
    const d = t.due?.slice(0, 10);
    const late = !!d && d < today && t.status !== 'done';
    return (
      <div key={t.id} className="task clickable" onClick={() => setEditing(t)} title="Click to edit">
        <input type="checkbox" className="chk" checked={t.status === 'done'} onClick={e => e.stopPropagation()} onChange={() => toggle(t)} />
        <span className="grow">
          <span className={t.status === 'done' ? 'done' : ''}>{hl(t.title, q)}</span>
          {t.notes && <small className="tnotes">{q && !t.title.toLowerCase().includes(q) && t.notes.toLowerCase().includes(q) ? hl(t.notes.split('\n').find(l => l.toLowerCase().includes(q)) ?? '', q) : t.notes.split('\n')[0]}</small>}
        </span>
        {!!t.spent && <span className="tag" title="Time spent in focus sessions">⏱ {spentLabel(t.spent)}</span>}
        {t.status !== 'done' && <button className="x focus-btn" title="Focus for 25 minutes on this task" onClick={e => { e.stopPropagation(); window.dispatchEvent(new CustomEvent('memoraine:focus', { detail: { id: t.id, title: t.title, minutes: 25 } })); }}>▶</button>}
        {t.repeat && <span className="tag"><Icon name="repeat" size={12} />{t.repeat}</span>}
        {t.priority > 0 && <span className={'tag p' + t.priority}>{PRI[t.priority]}</span>}
        {d && <span className={'tag' + (late ? ' late' : d === today ? ' today' : '')}>{d === today ? 'Today' : d}{t.due!.length > 10 && ` · ${t.due!.slice(11, 16)}`}</span>}
        <button className="x" title="Delete" onClick={async e => { e.stopPropagation(); await db.run('DELETE FROM tasks WHERE id=?', [t.id]); }}><Icon name="x" size={15} /></button>
      </div>);
  };

  return (
    <div className="doc">
      <h1>Tasks</h1>
      <p className="muted" style={{ margin: 0 }}>{open} open · {tasks.length - open} completed</p>
      <div className="addbar">
        <input className="grow" placeholder="Add a task and press Enter…" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <DatePicker value={due} onChange={d => { setDue(d); if (!d) setTime(''); }} placeholder="Due date" />
        <Select value={time} options={timeOptions(time || undefined, true)} onChange={setTime} disabled={!due} placeholder="Time" className="w120" />
        <Select value={pri} options={PRI_OPTS} onChange={setPri} className="w150" />
        <Select value={rep} options={REPEAT_OPTS} onChange={setRep} className="w140" />
        <button className="btn primary" onClick={add}><Icon name="plus" size={15} />Add</button>
      </div>
      {heard.length > 0 && title.trim() && <div className="heard muted small" aria-live="polite">Understood: {heard.map(h => <span key={h} className="chip">{h}</span>)}<span> · the boxes above override this</span></div>}
      <div className="tabrow">
      <div className="seg">
        {TABS.map(([f, label]) => <button key={f} className={!q && filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{label}</button>)}
      </div>
      <div className="seg" title="How to show the tasks">
        <button className={mode === 'list' ? 'on' : ''} onClick={() => setMode('list')}>List</button>
        <button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Board</button>
      </div>
      <div className="tsearch">
        <Icon name="search" size={15} />
        <input ref={searchRef} value={query} placeholder="Search tasks…  Ctrl+F" onChange={e => setQuery(e.target.value)} onKeyDown={e => e.key === 'Escape' && setQuery('')} />
        {query && <button className="x on" title="Clear search" onClick={() => setQuery('')}><Icon name="x" size={14} /></button>}
      </div>
      </div>
      {q && <p className="muted" style={{ margin: '0 0 8px' }}>{shown.length} {shown.length === 1 ? 'result' : 'results'} for “{query.trim()}”</p>}
      {mode === 'list' ? <>{shown.map(card)}{shown.length === 0 && <div className="empty">{q ? `No tasks match “${query.trim()}”.` : 'Nothing here. Enjoy the calm ✨'}</div>}</> :
        <><div className="board">{COLS.map(([k, label]) => (
          <div key={k} className={'col' + (over === k ? ' over' : '')} onDragOver={e => { e.preventDefault(); setOver(k); }} onDragLeave={() => setOver('')}
            onDrop={async e => {
              setOver(''); const id = +e.dataTransfer.getData('id'), t = tasks.find(x => x.id === id);
              if (t && k === 'done' && t.status !== 'done') return toggleTask(t); // finishing a repeating task queues the next one, like ticking it
              await db.run('UPDATE tasks SET status=? WHERE id=?', [k, id]);
            }}>
            <h4>{label} <span>{shown.filter(t => t.status === k).length}</span></h4>
            {shown.filter(t => t.status === k).map(t => <div key={t.id} draggable onDragStart={e => e.dataTransfer.setData('id', String(t.id))}>{card(t)}</div>)}
          </div>))}</div>{shown.length === 0 && <div className="empty">{q ? `No tasks match “${query.trim()}”.` : 'Nothing here. Enjoy the calm ✨'}</div>}</>}
      {editing && <TaskEditor task={editing} close={() => setEditing(null)} />}
    </div>
  );
}

function TaskEditor({ task, close }: { task: Task; close: () => void }) {
  const [t, setT] = useState({ ...task, notes: task.notes ?? '', due: task.due ?? '' });
  const date = t.due.slice(0, 10), time = t.due.slice(11, 16);
  const setDate = (d: string) => setT({ ...t, due: d ? d + (time ? 'T' + time : '') : '' });
  const setTime = (tm: string) => setT({ ...t, due: date ? date + (tm ? 'T' + tm : '') : '' });
  const [blockMin, setBlockMin] = useState(60);
  const blocked = timeBlock(t.due, blockMin);
  async function putOnCalendar() {
    if (!blocked) return;
    await db.run('INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES(?,?,?,0,?,10,?)', [t.title.trim() || task.title, blocked.start, blocked.end, '#2f7f73', '']);
    emitData(); db.toast({ title: 'Added to your calendar', sub: `${t.title.trim()} · ${blocked.start.slice(11)}–${blocked.end.slice(11)}`, icon: '📅' }); close();
  }
  async function save() {
    if (!t.title.trim()) return;
    const moved = (t.due || '').slice(0, 10) !== (task.due || '').slice(0, 10) || t.repeat !== task.repeat; // a new date or repeat starts a new series
    await db.run('UPDATE tasks SET title=?, notes=?, due=?, priority=?, repeat=?, status=?' + (moved ? ", anchor=''" : '') + ' WHERE id=?',
      [t.title.trim(), t.notes, t.due || null, t.priority, t.repeat, t.status, t.id]);
    // finishing a repeating task from here behaves like ticking it: queue the next one
    if (task.status !== 'done' && t.status === 'done' && t.repeat && t.due)
      await queueNext({ ...t, title: t.title.trim(), anchor: moved ? '' : t.anchor });
    close();
  }
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal form" onMouseDown={e => e.stopPropagation()} onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) save(); }}>
        <h3>Edit task</h3>
        <input autoFocus placeholder="Task title" value={t.title} onChange={e => setT({ ...t, title: e.target.value })} onKeyDown={e => e.key === 'Enter' && save()} />
        <textarea placeholder="Notes (optional)" rows={3} value={t.notes} onChange={e => setT({ ...t, notes: e.target.value })} />
        <div className="frow"><span>Due date</span><DatePicker value={date} onChange={setDate} /></div>
        <div className="frow"><span>Time</span><Select value={time} options={timeOptions(time || undefined, true)} onChange={setTime} disabled={!date} placeholder="No time" /></div>
        <div className="frow"><span>Time block</span><span className="timeblock"><Select value={blockMin} options={[[15, '15 min'], [30, '30 min'], [60, '1 hour'], [90, '1.5 hours'], [120, '2 hours']].map(([value, label]) => ({ value: value as number, label: label as string }))} onChange={setBlockMin} /><button className="btn" id="put-on-calendar" disabled={!blocked} onClick={putOnCalendar} title={blocked ? 'Add this task to the calendar as an event' : 'Give the task a due date first'}>Put on calendar</button></span></div>
        <div className="frow"><span>Priority</span><Select value={t.priority} options={PRI_OPTS} onChange={v => setT({ ...t, priority: v })} /></div>
        <div className="frow"><span>Repeat</span><Select value={t.repeat} options={REPEAT_OPTS} onChange={v => setT({ ...t, repeat: v })} /></div>
        <div className="frow"><span>Status</span><Select value={t.status} options={STATUS_OPTS} onChange={v => setT({ ...t, status: v })} /></div>
        <div className="addrow">
          <button className="btn danger" onClick={async () => { await db.run('DELETE FROM tasks WHERE id=?', [t.id]); close(); }}>Delete</button>
          <span className="spacer" />
          <button className="btn" onClick={close}>Cancel</button>
          <button className="btn primary" onClick={save}>Save</button>
        </div>
      </div>
    </div>
  );
}
