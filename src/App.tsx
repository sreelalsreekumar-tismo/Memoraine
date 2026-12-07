import { useCallback, useEffect, useState } from 'react';
import { db, Page, iso } from './api';
import Sidebar from './components/Sidebar';
import PageView from './components/PageView';
import Tasks from './components/Tasks';
import Calendar from './components/Calendar';
import Search from './components/Search';
import { Icon } from './components/Icons';

export type View = { kind: 'page'; id: number } | { kind: 'tasks' } | { kind: 'calendar' } | { kind: 'trash' } | { kind: 'home' };

export default function App() {
  const [pages, setPages] = useState<Page[]>([]);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [searching, setSearching] = useState(false);
  const [dark, setDark] = useState(localStorage.getItem('theme') === 'dark');
  const [collapsed, setCollapsed] = useState(localStorage.getItem('sidebar') === 'closed');

  const reload = useCallback(async () => {
    setPages(await db.all('SELECT id,parent_id,title,icon,favorite,trashed,updated_at FROM pages ORDER BY id') as Page[]);
  }, []);

  useEffect(() => { reload(); db.onNavigate(v => setView({ kind: v } as View)); }, [reload]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  useEffect(() => { localStorage.setItem('sidebar', collapsed ? 'closed' : 'open'); }, [collapsed]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(s => !s); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); newPage(null); }
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') { e.preventDefault(); setCollapsed(c => !c); }
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });

  async function newPage(parent: number | null) {
    const r = await db.run("INSERT INTO pages(parent_id,title) VALUES(?, '')", [parent]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  return (
    <div className="app">
      <Sidebar pages={pages} view={view} setView={setView} newPage={newPage} reload={reload}
        openSearch={() => setSearching(true)} dark={dark} toggleDark={() => setDark(!dark)}
        collapsed={collapsed} toggleSidebar={() => setCollapsed(c => !c)} />
      <main>
        {collapsed && <button className="iconbtn open-side" title="Show sidebar (Ctrl+\)" onClick={() => setCollapsed(false)}><Icon name="sidebar" /></button>}
        {view.kind === 'page' && <PageView key={view.id} id={view.id} pages={pages} reload={reload} setView={setView} newPage={newPage} />}
        {view.kind === 'tasks' && <Tasks />}
        {view.kind === 'calendar' && <Calendar />}
        {view.kind === 'trash' && <Trash pages={pages.filter(p => p.trashed)} reload={reload} />}
        {view.kind === 'home' && <Home pages={pages.filter(p => !p.trashed)} setView={setView} newPage={() => newPage(null)} />}
      </main>
      {searching && <Search close={() => setSearching(false)} open={v => { setView(v); setSearching(false); }} />}
    </div>
  );
}

function Home({ pages, setView, newPage }: { pages: Page[]; setView: (v: View) => void; newPage: () => void }) {
  const [stats, setStats] = useState({ due: 0, late: 0, events: 0 });
  useEffect(() => {
    const today = iso(new Date());
    (async () => {
      const due = await db.all("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND substr(due,1,10)=?", [today]);
      const late = await db.all("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [today]);
      const ev = await db.all("SELECT COUNT(*) AS n FROM events WHERE substr(start,1,10)=? OR (repeat='daily' AND substr(start,1,10)<=?)", [today, today]);
      setStats({ due: due[0].n, late: late[0].n, events: ev[0].n });
    })();
  }, []);
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8);
  return (
    <div className="doc">
      <div className="hero">
        <div className="date">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</div>
        <h1>{greet} 👋</h1>
        <p>Your private workspace. Everything stays on this PC.</p>
      </div>
      <div className="stats">
        <div className="stat"><b>{stats.due}</b><span>Tasks due today</span></div>
        <div className={'stat' + (stats.late ? ' alert' : '')}><b>{stats.late}</b><span>Overdue</span></div>
        <div className="stat"><b>{stats.events}</b><span>Events today</span></div>
      </div>
      <h3>Quick actions</h3>
      <div className="cards">
        <div className="card" onClick={newPage}><div className="ic"><Icon name="file" /></div><div className="t">New page</div><div className="s">Ctrl N</div></div>
        <div className="card" onClick={() => setView({ kind: 'tasks' })}><div className="ic"><Icon name="tasks" /></div><div className="t">Add a task</div><div className="s">Go to Tasks</div></div>
        <div className="card" onClick={() => setView({ kind: 'calendar' })}><div className="ic"><Icon name="calendar" /></div><div className="t">Schedule event</div><div className="s">Open Calendar</div></div>
      </div>
      <h3>Recent pages</h3>
      {recent.length === 0 ? <div className="empty">No pages yet. Create your first one.</div> :
        <div className="cards">{recent.map(p => (
          <div key={p.id} className="card" onClick={() => setView({ kind: 'page', id: p.id })}>
            <div className="ic">{p.icon || <Icon name="file" />}</div>
            <div className="t">{p.title || 'Untitled'}</div>
            <div className="s">{new Date(p.updated_at.replace(' ', 'T') + 'Z').toLocaleDateString()}</div>
          </div>))}</div>}
    </div>
  );
}

function Trash({ pages, reload }: { pages: Page[]; reload: () => void }) {
  return (
    <div className="doc"><h1>Trash</h1>
      <p className="muted">Pages you delete land here until you remove them for good.</p>
      {pages.length === 0 && <div className="empty">Trash is empty.</div>}
      {pages.map(p => (
        <div key={p.id} className="task">
          <span className="emoji">{p.icon || '📄'}</span><span className="grow">{p.title || 'Untitled'}</span>
          <button className="btn" onClick={async () => { await db.run('UPDATE pages SET trashed=0 WHERE id=?', [p.id]); reload(); }}>Restore</button>
          <button className="btn danger" onClick={async () => { if (confirm('Delete permanently?')) { await db.run('DELETE FROM pages WHERE id=?', [p.id]); reload(); } }}>Delete</button>
        </div>))}
    </div>
  );
}
