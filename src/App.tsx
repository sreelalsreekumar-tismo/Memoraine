import { useCallback, useEffect, useState } from 'react';
import { db, Page } from './api';
import Sidebar from './components/Sidebar';
import PageView from './components/PageView';
import Tasks from './components/Tasks';
import Calendar from './components/Calendar';
import Search from './components/Search';
import { startReminders } from './reminders';

export type View = { kind: 'page'; id: number } | { kind: 'tasks' } | { kind: 'calendar' } | { kind: 'trash' } | { kind: 'home' };

export default function App() {
  const [pages, setPages] = useState<Page[]>([]);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [searching, setSearching] = useState(false);
  const [dark, setDark] = useState(localStorage.getItem('theme') === 'dark');

  const reload = useCallback(async () => {
    setPages(await db.all('SELECT id,parent_id,title,icon,favorite,trashed,updated_at FROM pages ORDER BY id') as Page[]);
  }, []);

  useEffect(() => { reload(); startReminders(); }, [reload]);
  useEffect(() => { document.documentElement.dataset.theme = dark ? 'dark' : 'light'; localStorage.setItem('theme', dark ? 'dark' : 'light'); }, [dark]);
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); setSearching(s => !s); }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'n') { e.preventDefault(); newPage(null); }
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
        openSearch={() => setSearching(true)} dark={dark} toggleDark={() => setDark(!dark)} />
      <main>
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
  const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8);
  return (
    <div className="doc"><h1>Welcome to Memoraine</h1>
      <p className="muted">Your private, offline workspace. Everything is stored on this PC only. Ctrl+K searches, Ctrl+N makes a new page.</p>
      <button className="btn primary" onClick={newPage}>+ New page</button>
      <h3>Recent</h3>
      {recent.length === 0 && <p className="muted">No pages yet.</p>}
      {recent.map(p => <div key={p.id} className="row link" onClick={() => setView({ kind: 'page', id: p.id })}>{p.icon || '📄'} {p.title || 'Untitled'}</div>)}
    </div>
  );
}

function Trash({ pages, reload }: { pages: Page[]; reload: () => void }) {
  return (
    <div className="doc"><h1>Trash</h1>
      {pages.length === 0 && <p className="muted">Trash is empty.</p>}
      {pages.map(p => (
        <div key={p.id} className="row">{p.icon || '📄'} {p.title || 'Untitled'}
          <span className="spacer" />
          <button className="btn" onClick={async () => { await db.run('UPDATE pages SET trashed=0 WHERE id=?', [p.id]); reload(); }}>Restore</button>
          <button className="btn danger" onClick={async () => { if (confirm('Delete permanently?')) { await db.run('DELETE FROM pages WHERE id=?', [p.id]); reload(); } }}>Delete</button>
        </div>))}
    </div>
  );
}
