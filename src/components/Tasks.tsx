import { useCallback, useEffect, useState } from 'react';
import { db, Task, iso, nextRepeat } from '../api';
import { Icon } from './Icons';

const PRI = ['None', 'Low', 'Medium', 'High'];
const COLS = [['todo', 'To do'], ['doing', 'In progress'], ['done', 'Done']];
const TABS = [['all', 'All'], ['today', 'Today'], ['upcoming', 'Upcoming'], ['done', 'Done']] as const;

export default function Tasks() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [title, setTitle] = useState(''); const [due, setDue] = useState(''); const [pri, setPri] = useState(0); const [rep, setRep] = useState('');
  const [filter, setFilter] = useState<'all' | 'today' | 'upcoming' | 'done'>('all');
  const [mode, setMode] = useState<'list' | 'board'>('list');
  const [over, setOver] = useState('');
  const load = useCallback(async () => setTasks(await db.all('SELECT * FROM tasks ORDER BY due IS NULL, due, priority DESC, id') as Task[]), []);
  useEffect(() => { load(); }, [load]);
  const today = iso(new Date());

  async function add() {
    if (!title.trim()) return;
    await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [title.trim(), due || null, pri, rep]);
    setTitle(''); setDue(''); setPri(0); setRep(''); load();
  }
  async function toggle(t: Task) {
    if (t.status !== 'done') {
      await db.run("UPDATE tasks SET status='done' WHERE id=?", [t.id]);
      if (t.repeat && t.due) await db.run('INSERT INTO tasks(title,due,priority,repeat) VALUES(?,?,?,?)', [t.title, nextRepeat(t.due, t.repeat), t.priority, t.repeat]);
    } else await db.run("UPDATE tasks SET status='todo' WHERE id=?", [t.id]);
    load();
  }
  const shown = tasks.filter(t =>
    filter === 'all' ? t.status !== 'done' : filter === 'done' ? t.status === 'done' :
    filter === 'today' ? t.status !== 'done' && !!t.due && t.due.slice(0, 10) <= today :
    t.status !== 'done' && !!t.due && t.due.slice(0, 10) > today);
  const open = tasks.filter(t => t.status !== 'done').length;

  const card = (t: Task) => {
    const d = t.due?.slice(0, 10);
    const late = !!d && d < today && t.status !== 'done';
    return (
      <div key={t.id} className="task">
        <input type="checkbox" className="chk" checked={t.status === 'done'} onChange={() => toggle(t)} />
        <span className={'grow' + (t.status === 'done' ? ' done' : '')}>{t.title}</span>
        {t.repeat && <span className="tag"><Icon name="repeat" size={12} />{t.repeat}</span>}
        {t.priority > 0 && <span className={'tag p' + t.priority}>{PRI[t.priority]}</span>}
        {d && <span className={'tag' + (late ? ' late' : d === today ? ' today' : '')}>{d === today ? 'Today' : d}</span>}
        <button className="x" title="Delete" onClick={async () => { await db.run('DELETE FROM tasks WHERE id=?', [t.id]); load(); }}><Icon name="x" size={15} /></button>
      </div>);
  };

  return (
    <div className="doc wide">
      <h1>Tasks</h1>
      <p className="muted" style={{ margin: 0 }}>{open} open · {tasks.length - open} completed</p>
      <div className="addbar">
        <input className="grow" placeholder="Add a task and press Enter…" value={title} onChange={e => setTitle(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} />
        <input type="date" value={due} onChange={e => setDue(e.target.value)} />
        <select value={pri} onChange={e => setPri(+e.target.value)}>{PRI.map((p, i) => <option key={p} value={i}>{i ? p + ' priority' : 'Priority'}</option>)}</select>
        <select value={rep} onChange={e => setRep(e.target.value)}><option value="">No repeat</option>{['daily', 'weekly', 'monthly', 'yearly'].map(r => <option key={r}>{r}</option>)}</select>
        <button className="btn primary" onClick={add}><Icon name="plus" size={15} />Add</button>
      </div>
      <div className="seg">
        {TABS.map(([f, label]) => <button key={f} className={filter === f && mode === 'list' ? 'on' : ''} onClick={() => { setFilter(f); setMode('list'); }}>{label}</button>)}
        <button className={mode === 'board' ? 'on' : ''} onClick={() => setMode('board')}>Board</button>
      </div>
      {mode === 'list' ? <>{shown.map(card)}{shown.length === 0 && <div className="empty">Nothing here. Enjoy the calm ✨</div>}</> :
        <div className="board">{COLS.map(([k, label]) => (
          <div key={k} className={'col' + (over === k ? ' over' : '')} onDragOver={e => { e.preventDefault(); setOver(k); }} onDragLeave={() => setOver('')}
            onDrop={async e => { setOver(''); await db.run('UPDATE tasks SET status=? WHERE id=?', [k, +e.dataTransfer.getData('id')]); load(); }}>
            <h4>{label} <span>{tasks.filter(t => t.status === k).length}</span></h4>
            {tasks.filter(t => t.status === k).map(t => <div key={t.id} draggable onDragStart={e => e.dataTransfer.setData('id', String(t.id))}>{card(t)}</div>)}
          </div>))}</div>}
    </div>
  );
}
