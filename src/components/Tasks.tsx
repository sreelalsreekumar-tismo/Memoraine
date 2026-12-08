import { useCallback, useEffect, useState } from 'react';
import { db, Task, iso, toggleTask, onData, nextRepeat } from '../api';
import { Icon } from './Icons';
import { DatePicker, Select, timeOptions } from './Pickers';

const PRI = ['None', 'Low', 'Medium', 'High'];
const COLS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
const TABS = [['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['done', 'Done']] as const;
const PRI_OPTS = [{ value: 0, label: 'No priority' }, { value: 1, label: 'Low priority' }, { value: 2, label: 'Medium priority' }, { value: 3, label: 'High priority' }];
const REPEAT_OPTS = [{ value: '', label: 'No repeat' }, { value: 'daily', label: 'Every day' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }];
const STATUS_OPTS = COLS.map(([value, label]) => ({ value, label }));

export default function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState(''); const [due, setDue] = useState(''); const [pri, setPri] = useState(0); const [rep, setRep] = useState('');
  const [filter, setFilter] = useState<'all' | 'today' | 'upcoming' | 'done'>('all');
  const [mode, setMode] = useState<'list' | 'board'>('list');
  const [over, setOver] = useState('');
  const [editing, setEditing] = useState<Task | null>(null);
  const load = useCallback(async () => setTasks(await db.all('SELECT * FROM tasks ORDER BY due IS NULL, due, priority DESC, id') as Task[]), []);
  useEffect(() => { load(); return onData(load); }, [load]);
  const today = iso(new Date());

  async function add() {
    if (!title.trim()) return;
    await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [title.trim(), due || null, pri, rep]);
    setTitle(''); setDue(''); setPri(0); setRep('');
  }
  const toggle = (t: Task) => toggleTask(t);
  const shown = tasks.filter(t =>
    filter === 'all' ? t.status !== 'done' : filter === 'done' ? t.status === 'done' :
    filter === 'today' ? t.status !== 'done' && !!t.due && t.due.slice(0, 10) <= today :
    t.status !== 'done' && !!t.due && t.due.slice(0, 10) > today);
  const open = tasks.filter(t => t.status !== 'done').length;

  const card = (t: Task) => {
    const d = t.due?.slice(0, 10);
    const late = !!d && d < today && t.status !== 'done';
    return (
      <div key={t.id} className="task clickable" onClick={() => setEditing(t)} title="Click to edit">
        <input type="checkbox" className="chk" checked={t.status === 'done'} onClick={e => e.stopPropagation()} onChange={() => toggle(t)} />
        <span className="grow">
          <span className={t.status === 'done' ? 'done' : ''}>{t.title}</span>
          {t.notes && <small className="tnotes">{t.notes.split('\n')[0]}</small>}
        </span>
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
        <DatePicker value={due} onChange={setDue} placeholder="Due date" />
        <Select value={pri} options={PRI_OPTS} onChange={setPri} className="w150" />
        <Select value={rep} options={REPEAT_OPTS} onChange={setRep} className="w140" />
        <button className="btn primary" onClick={add}><Icon name="plus" size={15} />Add</button>
      </div>
      <div className="seg">
        {TABS.map(([f, label]) => <button key={f} className={filter === f && mode === 'list' ? 'on' : ''} onClick={() => { setFilter(f); setMode('list'); }}>{label}</button>)}
        <button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Board</button>
      </div>
      {mode === 'list' ? <>{shown.map(card)}{shown.length === 0 && <div className="empty">Nothing here. Enjoy the calm ✨</div>}</> :
        <div className="board">{COLS.map(([k, label]) => (
          <div key={k} className={'col' + (over === k ? ' over' : '')} onDragOver={e => { e.preventDefault(); setOver(k); }} onDragLeave={() => setOver('')}
            onDrop={async e => { setOver(''); await db.run('UPDATE tasks SET status=? WHERE id=?', [k, +e.dataTransfer.getData('id')]); }}>
            <h4>{label} <span>{tasks.filter(t => t.status === k).length}</span></h4>
            {tasks.filter(t => t.status === k).map(t => <div key={t.id} draggable onDragStart={e => e.dataTransfer.setData('id', String(t.id))}>{card(t)}</div>)}
          </div>))}</div>}
      {editing && <TaskEditor task={editing} close={() => setEditing(null)} />}
    </div>
  );
}

function TaskEditor({ task, close }: { task: Task; close: () => void }) {
  const [t, setT] = useState({ ...task, notes: task.notes ?? '', due: task.due ?? '' });
  const date = t.due.slice(0, 10), time = t.due.slice(11, 16);
  const setDate = (d: string) => setT({ ...t, due: d ? d + (time ? 'T' + time : '') : '' });
  const setTime = (tm: string) => setT({ ...t, due: date ? date + (tm ? 'T' + tm : '') : '' });
  async function save() {
    if (!t.title.trim()) return;
    await db.run('UPDATE tasks SET title=?, notes=?, due=?, priority=?, repeat=?, status=? WHERE id=?',
      [t.title.trim(), t.notes, t.due || null, t.priority, t.repeat, t.status, t.id]);
    // finishing a repeating task from here behaves like ticking it: queue the next one
    if (task.status !== 'done' && t.status === 'done' && t.repeat && t.due)
      await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [t.title.trim(), nextRepeat(t.due, t.repeat), t.priority, t.repeat]);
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
