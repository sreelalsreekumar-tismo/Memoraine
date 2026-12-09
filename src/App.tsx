import { useCallback, useEffect, useState } from 'react';
import { db, Section, Page, iso, onData, emitData, emitPageChanged, restorePage, deletePageForever, openDailyNote } from './api';
import Rail from './components/Rail';
import PageTree from './components/PageTree';
import PageView from './components/PageView';
import Tasks from './components/Tasks';
import Calendar from './components/Calendar';
import Search from './components/Search';
import TodayDock from './components/TodayDock';
import Settings, { DEFAULT_PREFS, Prefs } from './components/Settings';
import { Icon } from './components/Icons';
import Confirm from './components/Confirm';
import Tooltip from './components/Tooltip';
import { PagesContext } from './pagesContext';
import { meetingBody, meetingTitle } from './templates';

export type View = { kind: 'page'; id: number } | { kind: 'tasks'; q?: string } | { kind: 'calendar'; day?: string } | { kind: 'trash' } | { kind: 'home' } | { kind: 'settings' };

const loadPrefs = (): Prefs => {
  try {
    const saved = localStorage.getItem('prefs');
    if (saved) return { ...DEFAULT_PREFS, ...JSON.parse(saved) };
    const legacy = localStorage.getItem('theme'); // from the earlier design, keep the user's choice
    return legacy === 'dark' || legacy === 'light' ? { ...DEFAULT_PREFS, theme: legacy } : DEFAULT_PREFS;
  } catch { return DEFAULT_PREFS; }
};
const num = (k: string, d: number) => Number(localStorage.getItem(k)) || d;
const flag = (k: string, d: boolean) => (localStorage.getItem(k) ?? String(d)) === 'true';

export default function App() {
  const [pages, setPages] = useState<Page[]>([]);
  const [view, setView] = useState<View>({ kind: 'home' });
  const [searching, setSearching] = useState(false);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [treeOpen, setTreeOpen] = useState(flag('tree', true));
  const [dockOpen, setDockOpen] = useState(flag('dock', true));
  const [treeW, setTreeW] = useState(num('treeW', 240));
  const [dockW, setDockW] = useState(num('dockW', 300));
  const [focus, setFocus] = useState(false);
  const [hour, setHour] = useState(new Date().getHours());
  const [overdue, setOverdue] = useState(false);

  const [sections, setSections] = useState<Section[]>([]);
  const reload = useCallback(async () => {
    setSections(await db.all('SELECT id,name,open FROM sections ORDER BY id') as Section[]);
    setPages(await db.all("SELECT id,parent_id,title,icon,favorite,trashed,updated_at,section_id FROM pages WHERE COALESCE(kind,'')='' ORDER BY id") as Page[]);
  }, []);
  const refreshOverdue = useCallback(async () => {
    const r = await db.all("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [iso(new Date())]);
    setOverdue(r[0].n > 0);
  }, []);
  useEffect(() => {
    db.onNavigate(v => setView({ kind: v } as View));
    const offCapture = db.onDataChanged(pageId => { // quick capture saved something
      emitData();
      if (pageId) emitPageChanged(pageId);
      reload();
    });
    refreshOverdue();
    const off = onData(refreshOverdue); // any task change anywhere updates the badge
    const t = setInterval(() => { setHour(new Date().getHours()); refreshOverdue(); }, 60000); // also covers midnight rollover
    return () => { off(); offCapture(); clearInterval(t); };
  }, [refreshOverdue, reload]);
  useEffect(() => { reload(); }, [view, reload]); // runs once on mount and on every navigation
  useEffect(() => { // something else (Claude Code, quick capture) may have changed the notes while the window was in the background
    const h = () => { reload(); emitData(); };
    window.addEventListener('focus', h); return () => window.removeEventListener('focus', h);
  }, [reload]);

  // theme, reading preferences
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && (hour >= 19 || hour < 6));
  useEffect(() => {
    const r = document.documentElement;
    r.dataset.theme = dark ? 'dark' : 'light';
    r.style.setProperty('--editor-size', { S: '15.5px', M: '17px', L: '19px' }[prefs.size]);
    r.style.setProperty('--editor-font', prefs.font === 'serif' ? 'var(--serif)' : 'var(--sans)');
    r.style.setProperty('--page-max', { narrow: '712px', normal: '832px', wide: '1000px', full: 'none' }[prefs.width]);
    r.style.setProperty('--doc-max', { narrow: '860px', normal: '1100px', wide: '1400px', full: 'none' }[prefs.width]);
    localStorage.setItem('prefs', JSON.stringify(prefs));
    db.setTheme(dark ? 'dark' : 'light'); // title bar and window background follow the app theme
  }, [prefs, dark]);
  useEffect(() => { localStorage.setItem('treeW', String(treeW)); localStorage.setItem('dockW', String(dockW)); }, [treeW, dockW]);
  useEffect(() => { localStorage.setItem('tree', String(treeOpen)); localStorage.setItem('dock', String(dockOpen)); }, [treeOpen, dockOpen]);

  // eye-rest nudge (20-20-20)
  useEffect(() => {
    if (!prefs.eyeRest) return;
    const t = setInterval(() => db.toast({ title: 'Time for an eye break', sub: 'Look at something 20 feet away for 20 seconds', icon: '👀' }), 20 * 60000);
    return () => clearInterval(t);
  }, [prefs.eyeRest]);

  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      if (mod && k === 'k') { e.preventDefault(); setSearching(s => !s); }
      else if (mod && e.shiftKey && k === 'f') { e.preventDefault(); setFocus(f => !f); }
      else if (mod && k === 'n') { e.preventDefault(); newPage(null); }
      else if (mod && k === 'd') { e.preventDefault(); openDaily(iso(new Date())); }
      else if (mod && k === 'j') { e.preventDefault(); setDockOpen(d => !d); }
      else if (k === 'escape' && focus && !e.defaultPrevented) setFocus(false); // editor consumed Esc (e.g. closing the / menu)
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });

  async function openDaily(day: string) { setView({ kind: 'page', id: await openDailyNote(day) }); }

  async function newMeeting() {
    const d = new Date(), body = meetingBody(d);
    const r = await db.run('INSERT INTO pages(parent_id,title,icon,content,text) VALUES(NULL,?,?,?,?)', [meetingTitle(d), '🗓️', body, body.replace(/<[^>]+>/g, ' ')]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  async function newPage(parent: number | null, section: number | null = null) {
    const r = await db.run("INSERT INTO pages(parent_id,title,section_id) VALUES(?, '', ?)", [parent, parent === null ? section : null]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  return (
    <PagesContext.Provider value={{ pages, open: pid => setView({ kind: 'page', id: pid }) }}>
    <div className={'app' + (focus ? ' focus' : '')}>
      {!focus && <Rail view={view} setView={setView} treeOpen={treeOpen} toggleTree={() => setTreeOpen(o => !o)} dockOpen={dockOpen} toggleDock={() => setDockOpen(o => !o)}
        openSearch={() => setSearching(true)} enterFocus={() => setFocus(true)} overdue={overdue} />}
      {!focus && treeOpen && <><PageTree pages={pages} sections={sections} reload={reload} view={view} setView={setView} newPage={newPage} width={treeW} />
        <Resizer width={treeW} min={160} max={480} sign={1} onResize={setTreeW} onReset={() => setTreeW(240)} /></>}
      <main className="canvas">
        {focus && <button className="btn exit-focus" onClick={() => setFocus(false)}><Icon name="x" size={14} />Exit focus (Esc)</button>}
        {view.kind === 'page' && <PageView key={view.id} id={view.id} pages={pages} sections={sections} reload={reload} setView={setView} newPage={newPage} />}
        {view.kind === 'tasks' && <Tasks key={view.q ?? ''} initialQuery={view.q} />}
        {view.kind === 'calendar' && <Calendar key={view.day ?? ''} initialDay={view.day} openDaily={openDaily} />}
        {view.kind === 'settings' && <Settings prefs={prefs} set={p => setPrefs(s => ({ ...s, ...p }))} />}
        {view.kind === 'trash' && <Trash pages={pages.filter(p => p.trashed === 1)} all={pages} reload={reload} />}
        {view.kind === 'home' && <Home pages={pages.filter(p => !p.trashed)} setView={setView} newPage={() => newPage(null)} newMeeting={newMeeting} />}
      </main>
      {!focus && dockOpen && <><Resizer width={dockW} min={220} max={560} sign={-1} onResize={setDockW} onReset={() => setDockW(300)} /><TodayDock width={dockW} openToday={() => openDaily(iso(new Date()))} /></>}
      <Tooltip />
      {searching && <Search close={() => setSearching(false)} open={v => { setView(v); setSearching(false); }} />}
    </div>
    </PagesContext.Provider>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function Resizer({ width, min, max, sign, onResize, onReset }: { width: number; min: number; max: number; sign: 1 | -1; onResize: (w: number) => void; onReset: () => void }) {
  const [drag, setDrag] = useState(false);
  return (
    <div className={'resizer' + (drag ? ' drag' : '')} title="Drag to resize · double-click to reset" onDoubleClick={onReset}
      onMouseDown={e => {
        e.preventDefault(); setDrag(true); document.body.classList.add('resizing');
        const startX = e.clientX, startW = width; // width follows the total movement, so it never drifts from the cursor at a limit
        const move = (ev: MouseEvent) => onResize(clamp(startW + sign * (ev.clientX - startX), min, max));
        const up = () => { setDrag(false); document.body.classList.remove('resizing'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      }} />
  );
}

function Home({ pages, setView, newPage, newMeeting }: { pages: Page[]; setView: (v: View) => void; newPage: () => void; newMeeting: () => void }) {
  const [stats, setStats] = useState({ due: 0, late: 0, open: 0 });
  useEffect(() => {
    const today = iso(new Date());
    (async () => {
      const q = async (sql: string, p: any[] = []) => (await db.all(sql, p))[0].n as number;
      setStats({
        due: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND substr(due,1,10)=?", [today]),
        late: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [today]),
        open: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done'"),
      });
    })();
  }, []);
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8);
  const parentPath = (p: Page) => { // "Parent / Child" chain above a subpage, so it is clear which page it belongs to
    const names: string[] = []; let cur = pages.find(x => x.id === p.parent_id);
    while (cur && names.length < 5) { names.unshift(cur.title || 'Untitled'); cur = pages.find(x => x.id === cur!.parent_id); }
    return names.join(' / ');
  };
  return (
    <div className="doc">
      <div className="hero">
        <div className="date">{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}</div>
        <h1>{greet}.</h1>
        <p>One calm place for your notes, tasks and time.</p>
      </div>
      <div className="today-card">
        <div><b>{stats.due}</b><span>due today</span></div>
        <div className={stats.late ? 'alert' : ''}><b>{stats.late}</b><span>overdue</span></div>
        <div><b>{stats.open}</b><span>open tasks</span></div>
      </div>
      <div className="quick">
        <button className="btn primary" onClick={newPage}><Icon name="plus" size={15} />New page</button>
        <button className="btn" onClick={newMeeting}><Icon name="clock" size={15} />New meeting note</button>
        <button className="btn" onClick={() => setView({ kind: 'tasks' })}><Icon name="tasks" size={15} />Tasks</button>
        <button className="btn" onClick={() => setView({ kind: 'calendar' })}><Icon name="calendar" size={15} />Calendar</button>
      </div>
      <h3>Recent pages</h3>
      {recent.length === 0 ? <div className="empty">A blank page is a good place to begin.</div> :
        recent.map(p => (
          <div key={p.id} className="list-row" onClick={() => setView({ kind: 'page', id: p.id })}>
            {p.icon ? <span className="emoji">{p.icon}</span> : <Icon name="file" size={16} />}
            <span className="grow">{p.title || 'Untitled'}{parentPath(p) && <span className="path">in {parentPath(p)}</span>}</span>
            <span className="when">{new Date(p.updated_at.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          </div>))}
    </div>
  );
}

function Trash({ pages, all, reload }: { pages: Page[]; all: Page[]; reload: () => void }) {
  const subCount = (id: number): number => all.filter(x => x.parent_id === id && x.trashed).reduce((n, x) => n + 1 + subCount(x.id), 0);
  const subLabel = (id: number) => { const n = subCount(id); return n ? `${n} ${n === 1 ? 'subpage' : 'subpages'}` : ''; };
  const [pending, setPending] = useState<Page | null>(null);
  return (
    <div className="doc"><h1>Trash</h1>
      <p className="muted">Deleted pages rest here until you remove them for good.</p>
      {pages.length === 0 && <div className="empty">Trash is empty.</div>}
      {pages.map(p => (
        <div key={p.id} className="task">
          <span className="emoji">{p.icon || '📄'}</span><span className="grow">{p.title || 'Untitled'}{subLabel(p.id) && <span className="muted"> · +{subLabel(p.id)}</span>}</span>
          <button className="btn" onClick={async () => { await restorePage(p.id); reload(); }}>Restore</button>
          <button className="btn danger" onClick={() => setPending(p)}>Delete</button>
        </div>))}
      {pending && <Confirm title="Delete permanently?" message={`“${pending.title || 'Untitled'}”${subLabel(pending.id) ? ` and its ${subLabel(pending.id)}` : ''} will be removed for good. This can't be undone.`} confirmLabel="Delete"
        onCancel={() => setPending(null)} onConfirm={async () => { await deletePageForever(pending.id); setPending(null); reload(); }} />}
    </div>
  );
}
