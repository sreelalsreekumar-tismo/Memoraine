import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { db, daysLeft, emptyTrash, TRASH_DAYS, Section, Page, iso, onData, emitData, emitPageChanged, restorePage, deletePageForever, openDailyNote } from './api';
import Rail from './components/Rail';
import PageTree from './components/PageTree';
import PageView from './components/PageView';
import Tasks from './components/Tasks';
import Calendar from './components/Calendar';
import Search from './components/Search';
import TodayDock from './components/TodayDock';
import MobileTabs from './components/MobileTabs';
import Settings, { DEFAULT_PREFS, Prefs } from './components/Settings';
import { Icon } from './components/Icons';
import { DayDate } from './components/DayDate';
import Confirm from './components/Confirm';
import Tooltip from './components/Tooltip';
import Toast, { ToastMsg } from './components/Toast';
import ShortcutsModal from './components/Shortcuts';
import { PagesContext } from './pagesContext';
import { meetingBody, meetingTitle, Template } from './templates';
import { TemplatePicker } from './components/PageExtras';
import { parseTags } from './tags';

export type View = { kind: 'page'; id: number } | { kind: 'tasks'; q?: string } | { kind: 'calendar'; day?: string } | { kind: 'trash' } | { kind: 'home' } | { kind: 'settings' } | { kind: 'pages' };

const loadPrefs = (): Prefs => {
  try {
    const saved = localStorage.getItem('prefs');
    if (saved) return { ...DEFAULT_PREFS, ...JSON.parse(saved) };
    const legacy = localStorage.getItem('theme'); // from the earlier design, keep the user's choice
    return legacy === 'dark' || legacy === 'light' ? { ...DEFAULT_PREFS, theme: legacy } : DEFAULT_PREFS;
  } catch { return DEFAULT_PREFS; }
};
/** Start where the user left off. Only the place is stored (not a search text); a deleted page is caught after loading. */
const MOBILE = !!(window as any).__mobile; // the phone app: bottom tab bar instead of the side bar
const loadView = (): View => {
  try {
    const v = JSON.parse(localStorage.getItem('view') || 'null');
    if (v?.kind === 'page' && Number.isInteger(v.id)) return { kind: 'page', id: v.id };
    if (['tasks', 'calendar', 'trash', 'settings', ...(MOBILE ? ['pages'] : [])].includes(v?.kind)) return { kind: v.kind } as View;
  } catch { /* nothing saved yet */ }
  return { kind: 'home' };
};
const num = (k: string, d: number) => Number(localStorage.getItem(k)) || d;
const flag = (k: string, d: boolean) => (localStorage.getItem(k) ?? String(d)) === 'true';

export default function App() {
  const [pages, setPages] = useState<Page[]>([]);
  const [view, setView] = useState<View>(loadView);
  const canvas = useRef<HTMLElement>(null), viewId = view.kind === 'page' ? view.id : 0;
  useLayoutEffect(() => { canvas.current?.scrollTo(0, 0); }, [view.kind, viewId]); // a screen opens at its top, not where the previous one was scrolled to
  const [toast, setToast] = useState<ToastMsg | null>(null);
  const [showKeys, setShowKeys] = useState(false);
  const notify = (text: string, undo?: () => void) => setToast({ id: Date.now(), text, undo });
  const [searching, setSearching] = useState(false);
  const [searchQ, setSearchQ] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => { const h = (e: Event) => { setSearchQ(String((e as CustomEvent).detail || '')); setSearching(true); }; window.addEventListener('memoraine:search', h); return () => window.removeEventListener('memoraine:search', h); }, []);
  const [prefs, setPrefs] = useState<Prefs>(loadPrefs);
  const [treeOpen, setTreeOpen] = useState(flag('tree', true));
  const [dockOpen, setDockOpen] = useState(flag('dock', true));
  const [treeW, setTreeW] = useState(num('treeW', 240));
  const [dockW, setDockW] = useState(num('dockW', 300));
  const [focus, setFocus] = useState(false);
  // Auto follows the computer's own light / dark setting and changes the moment that does
  const [systemDark, setSystemDark] = useState(() => window.matchMedia('(prefers-color-scheme: dark)').matches);
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)'), on = () => setSystemDark(mq.matches);
    mq.addEventListener('change', on); return () => mq.removeEventListener('change', on);
  }, []);
  const [overdue, setOverdue] = useState(false);

  const [sections, setSections] = useState<Section[]>([]);
  const reload = useCallback(async () => {
    setSections(await db.all('SELECT id,name,open FROM sections ORDER BY id') as Section[]);
    setPages(await db.all("SELECT id,parent_id,title,icon,favorite,trashed,trashed_at,updated_at,section_id,tags FROM pages WHERE COALESCE(kind,'')='' ORDER BY id") as Page[]);
  }, []);
  const refreshOverdue = useCallback(async () => {
    const r = await db.all("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [iso(new Date())]);
    setOverdue(r[0].n > 0);
  }, []);
  useEffect(() => {
    db.onNavigate(v => setView({ kind: v } as View));
    const offCapture = db.onDataChanged(pageId => { // quick capture saved something, or another device changed the shared data (then pageId is ANY_PAGE)
      emitData();
      if (pageId) emitPageChanged(pageId);
      reload();
    });
    refreshOverdue();
    const off = onData(refreshOverdue); // any task change anywhere updates the badge
    const t = setInterval(() => { refreshOverdue(); }, 60000); // also covers midnight rollover
    return () => { off(); offCapture(); clearInterval(t); };
  }, [refreshOverdue, reload]);
  useEffect(() => { reload(); }, [view, reload]); // runs once on mount and on every navigation
  useEffect(() => { // remember where we are; a page that no longer exists sends us home
    localStorage.setItem('view', JSON.stringify(view.kind === 'page' ? { kind: 'page', id: view.id } : { kind: view.kind }));
  }, [view]);
  useEffect(() => {
    if (view.kind === 'page') db.all('SELECT id FROM pages WHERE id=? AND trashed=0', [view.id]).then(r => { if (!r.length) setView({ kind: 'home' }); });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- only the page restored at start-up needs checking
  useEffect(() => { // something else (Claude Code, quick capture) may have changed the notes while the window was in the background
    const h = () => { reload(); emitData(); };
    window.addEventListener('focus', h); return () => window.removeEventListener('focus', h);
  }, [reload]);

  // theme, reading preferences
  const dark = prefs.theme === 'dark' || (prefs.theme === 'auto' && systemDark);
  useEffect(() => {
    const r = document.documentElement;
    r.dataset.theme = dark ? 'dark' : 'light';
    r.style.setProperty('--editor-size', { S: '15.5px', M: '17px', L: '19px' }[prefs.size]);
    r.style.setProperty('--editor-font', prefs.font === 'serif' ? 'var(--serif)' : 'var(--sans)');
    r.style.setProperty('--page-max', { narrow: '712px', normal: '832px', wide: '1000px', full: 'none' }[prefs.width]);
    r.style.setProperty('--doc-max', { narrow: '860px', normal: '1100px', wide: '1400px', full: 'none' }[prefs.width]);
    localStorage.setItem('prefs', JSON.stringify(prefs));
    db.setTheme(prefs.theme === 'auto' ? 'system' : dark ? 'dark' : 'light'); // title bar and window background follow the app theme (Auto: the computer's)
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
      else if (mod && !e.shiftKey && !e.altKey && k === '1') { e.preventDefault(); setView({ kind: 'home' }); }
      else if (mod && !e.shiftKey && !e.altKey && k === '2') { e.preventDefault(); setView({ kind: 'tasks' }); }
      else if (mod && !e.shiftKey && !e.altKey && k === '3') { e.preventDefault(); setView({ kind: 'calendar' }); }
      else if (mod && k === ',') { e.preventDefault(); setView({ kind: 'settings' }); }
      else if (mod && k === '/') { e.preventDefault(); setShowKeys(s => !s); }
      else if (k === 'escape' && focus && !e.defaultPrevented && !searching && !showKeys && !document.querySelector('.overlay')) setFocus(false); // editor consumed Esc (e.g. closing the / menu)
    };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  });

  /** Things Ctrl+K can do besides finding pages. */
  const actions = [
    { label: 'New page', keys: 'Ctrl N', run: () => newPage(null) },
    { label: 'New meeting note', run: () => newMeeting() },
    { label: 'New page from template…', run: () => setPicking(true) },
    ...(view.kind === 'page' ? [{ label: 'Make this line a task', keys: 'Ctrl Shift T', run: () => window.dispatchEvent(new Event('memoraine:maketask')) }] : []),
    ...(view.kind === 'page' ? [{ label: 'Find in this page', keys: 'Ctrl F', run: () => window.dispatchEvent(new Event('memoraine:find')) }] : []),
    { label: "Open today's daily note", keys: 'Ctrl D', run: () => openDaily(iso(new Date())) },
    { label: 'Go to Home', keys: 'Ctrl 1', run: () => setView({ kind: 'home' }) },
    { label: 'Go to Tasks', keys: 'Ctrl 2', run: () => setView({ kind: 'tasks' }) },
    { label: 'Go to Calendar', keys: 'Ctrl 3', run: () => setView({ kind: 'calendar' }) },
    { label: 'Go to Trash', run: () => setView({ kind: 'trash' }) },
    { label: 'Open Settings', keys: 'Ctrl ,', run: () => setView({ kind: 'settings' }) },
    { label: 'Show or hide the page list', run: () => setTreeOpen(o => !o) },
    { label: 'Show or hide the Today panel', keys: 'Ctrl J', run: () => setDockOpen(o => !o) },
    { label: 'Focus mode', keys: 'Ctrl Shift F', run: () => setFocus(true) },
    { label: 'Switch between light and night theme', run: () => setPrefs(s => ({ ...s, theme: dark ? 'light' : 'dark' })) },
    { label: 'Show keyboard shortcuts', keys: 'Ctrl /', run: () => setShowKeys(true) },
  ];

  async function openDaily(day: string) { setView({ kind: 'page', id: await openDailyNote(day) }); }

  async function newMeeting() {
    const d = new Date(), body = meetingBody(d);
    const r = await db.run('INSERT INTO pages(parent_id,title,icon,content,text) VALUES(NULL,?,?,?,?)', [meetingTitle(d), '🗓️', body, body.replace(/<[^>]+>/g, ' ')]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  async function fromTemplate(t: Template) {
    setPicking(false);
    const r = await db.run('INSERT INTO pages(parent_id,title,icon,content,text) VALUES(NULL,?,?,?,?)', [t.name, t.icon || '', t.content, t.content.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim()]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  async function newPage(parent: number | null, section: number | null = null) {
    const r = await db.run("INSERT INTO pages(parent_id,title,section_id) VALUES(?, '', ?)", [parent, parent === null ? section : null]);
    await reload(); setView({ kind: 'page', id: r.id });
  }

  return (
    <PagesContext.Provider value={{ pages, open: pid => setView({ kind: 'page', id: pid }) }}>
    {!MOBILE && <div className="titlebar">Memoraine</div>}
    <div className={'app' + (focus ? ' focus' : '') + (MOBILE ? ' mobile' : '')}>
      {!focus && !MOBILE && <Rail view={view} setView={setView} treeOpen={treeOpen} toggleTree={() => setTreeOpen(o => !o)} dockOpen={dockOpen} toggleDock={() => setDockOpen(o => !o)}
        openSearch={() => setSearching(true)} enterFocus={() => setFocus(true)} openKeys={() => setShowKeys(true)} labels={prefs.railLabels} overdue={overdue} />}
      {!focus && !MOBILE && treeOpen && <><PageTree pages={pages} sections={sections} reload={reload} view={view} setView={setView} newPage={newPage} width={treeW} />
        <Resizer width={treeW} min={160} max={480} sign={1} onResize={setTreeW} onReset={() => setTreeW(240)} /></>}
      <main className="canvas" ref={canvas}>
        {focus && <button className="btn exit-focus" onClick={() => setFocus(false)}><Icon name="x" size={14} />Exit focus (Esc)</button>}
        {view.kind === 'page' && <PageView key={view.id} id={view.id} pages={pages} sections={sections} reload={reload} setView={setView} newPage={newPage} notify={notify} />}
        {view.kind === 'pages' && <PageTree pages={pages} sections={sections} reload={reload} view={view} setView={setView} newPage={newPage} />}
        {view.kind === 'tasks' && <Tasks key={view.q ?? ''} initialQuery={view.q} />}
        {view.kind === 'calendar' && <Calendar key={view.day ?? ''} initialDay={view.day} openDaily={openDaily} />}
        {view.kind === 'settings' && <Settings prefs={prefs} set={p => setPrefs(s => ({ ...s, ...p }))} />}
        {view.kind === 'trash' && <Trash pages={pages.filter(p => p.trashed === 1)} all={pages} reload={reload} />}
        {view.kind === 'home' && <Home pages={pages.filter(p => !p.trashed)} sections={sections} openToday={() => openDaily(iso(new Date()))} setView={setView} newPage={() => newPage(null)} newMeeting={newMeeting} fromTemplate={() => setPicking(true)} />}
      </main>
      {MOBILE && !focus && <MobileTabs view={view} setView={setView} openSearch={() => setSearching(true)} overdue={overdue} />}
      {!focus && !MOBILE && dockOpen && <><Resizer width={dockW} min={220} max={560} sign={-1} onResize={setDockW} onReset={() => setDockW(300)} /><TodayDock width={dockW} openToday={() => openDaily(iso(new Date()))} /></>}
      <Tooltip />
      {picking && <TemplatePicker close={() => setPicking(false)} onUse={fromTemplate} />}
      {searching && <Search initial={searchQ} close={() => { setSearching(false); setSearchQ(''); }} open={v => { setView(v); setSearching(false); setSearchQ(''); }} actions={actions} />}
      {showKeys && <ShortcutsModal close={() => setShowKeys(false)} />}
      <Toast toast={toast} close={() => setToast(null)} />
    </div>
    </PagesContext.Provider>
  );
}

const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, n));

function Resizer({ width, min, max, sign, onResize, onReset }: { width: number; min: number; max: number; sign: 1 | -1; onResize: (w: number) => void; onReset: () => void }) {
  const [drag, setDrag] = useState(false);
  return (
    <div className={'resizer' + (drag ? ' drag' : '')} title="Drag to resize, double-click to reset" onDoubleClick={onReset}
      onMouseDown={e => {
        e.preventDefault(); setDrag(true); document.body.classList.add('resizing');
        const startX = e.clientX, startW = width; // width follows the total movement, so it never drifts from the cursor at a limit
        const move = (ev: MouseEvent) => onResize(clamp(startW + sign * (ev.clientX - startX), min, max));
        const up = () => { setDrag(false); document.body.classList.remove('resizing'); window.removeEventListener('mousemove', move); window.removeEventListener('mouseup', up); };
        window.addEventListener('mousemove', move); window.addEventListener('mouseup', up);
      }} />
  );
}

function Home({ pages, sections, openToday, setView, newPage, newMeeting, fromTemplate }: { pages: Page[]; sections: Section[]; openToday: () => void; setView: (v: View) => void; newPage: () => void; newMeeting: () => void; fromTemplate: () => void }) {
  const [stats, setStats] = useState({ due: 0, late: 0, open: 0 });
  const loadStats = useCallback(async () => {
    const today = iso(new Date());
    const q = async (sql: string, p: any[] = []) => (await db.all(sql, p))[0].n as number;
    setStats({
      due: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND substr(due,1,10)=?", [today]),
      late: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done' AND due IS NOT NULL AND substr(due,1,10)<?", [today]),
      open: await q("SELECT COUNT(*) AS n FROM tasks WHERE status!='done'"),
    });
  }, []);
  useEffect(() => { loadStats(); return onData(loadStats); }, [loadStats]); // stays right when tasks change while Home is open
  const h = new Date().getHours();
  const greet = h < 12 ? 'Good morning' : h < 18 ? 'Good afternoon' : 'Good evening';
  const tagCounts = Object.entries(pages.reduce<Record<string, number>>((m, p) => { for (const t of parseTags(p.tags)) m[t] = (m[t] || 0) + 1; return m; }, {})).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 24);
  const recent = [...pages].sort((a, b) => b.updated_at.localeCompare(a.updated_at)).slice(0, 8);
  const parentPath = (p: Page) => { // "Parent / Child" chain above a subpage, so it is clear which page it belongs to
    const names: string[] = []; let cur = pages.find(x => x.id === p.parent_id);
    while (cur && names.length < 5) { names.unshift(cur.title || 'Untitled'); cur = pages.find(x => x.id === cur!.parent_id); }
    return names.join(' / ');
  };
  const sectionOf = (p: Page) => sections.find(s => s.id === p.section_id)?.name ?? '';
  return (
    <div className="doc">
      <div className="hero">
        {MOBILE && <button className="iconbtn home-set" aria-label="Settings" onClick={() => setView({ kind: 'settings' })}><Icon name="settings" size={22} /></button>}
        <h1 className="daydate"><DayDate day={iso(new Date())} /></h1>
        <p className="daybrief">{greet}. {stats.due ? <><b>{stats.due}</b> {stats.due === 1 ? 'task' : 'tasks'} due today</> : 'Nothing is due today'}{stats.late > 0 && <>, <span className="alert"><b>{stats.late}</b> overdue</span></>}{stats.open > 0 && <>, <b>{stats.open}</b> open in all</>}.</p>
      </div>
      <div className="quick">
        <button className="btn primary" onClick={newPage}><Icon name="plus" size={15} />New page</button>
        <button className="btn" onClick={newMeeting}><Icon name="clock" size={15} />New meeting note</button>
        <button className="btn" onClick={fromTemplate}><Icon name="file" size={15} />From template</button>
      </div>
      {MOBILE && <TodayDock inline openToday={openToday} />}
      <div className="ruled-head"><h3>Recent pages</h3>
        {tagCounts.length > 0 && <div className="tagcloud" aria-label="Tags">{tagCounts.map(([t, n]) => <button key={t} className="tagchip big" onClick={() => window.dispatchEvent(new CustomEvent('memoraine:search', { detail: '#' + t }))}>#{t} <span>{n}</span></button>)}</div>}</div>
      {recent.length === 0 ? MOBILE ? <div className="tips">
        <p>A blank page is a good place to begin. Three things worth knowing:</p>
        <ol>
          <li><b>Write a note.</b> Tap New page. Type <span className="kbd">/</span> on any line to add headings, lists and tables.</li>
          <li><b>Group your pages.</b> In Pages, the folder button next to the title makes a section, like Study or Work.</li>
          <li><b>Reminders.</b> Give a task or event a time and your phone reminds you, even when the app is closed.</li>
        </ol>
        <p className="muted">Your notes stay on this phone. Settings → Backup sends them to your computer.</p>
      </div> : <div className="tips">
        <p>A blank page is a good place to begin. Three things worth knowing:</p>
        <ol>
          <li><b>Write a note.</b> Press <span className="kbd">Ctrl N</span> or use New page. Type <span className="kbd">/</span> on any line to add headings, lists and tables.</li>
          <li><b>Group your pages.</b> In the page list, the folder button next to Pages makes a section, like Study or Work.</li>
          <li><b>Jot something down from anywhere.</b> Press <span className="kbd">Ctrl Alt N</span> in any program. It lands in Memoraine.</li>
        </ol>
        <p className="muted">Press <span className="kbd">Ctrl /</span> any time to see every shortcut.</p>
      </div> :
        recent.map(p => (
          <div key={p.id} className="list-row" onClick={() => setView({ kind: 'page', id: p.id })}>
            {p.icon ? <span className="emoji">{p.icon}</span> : <Icon name="file" size={17} />}
            <span className="grow">{p.title || 'Untitled'}{parentPath(p) && <span className="path">in {parentPath(p)}</span>}</span>
            <span className="when">{sectionOf(p) && sectionOf(p) + ', '}{new Date(p.updated_at.replace(' ', 'T') + 'Z').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span>
          </div>))}
    </div>
  );
}

function Trash({ pages, all, reload }: { pages: Page[]; all: Page[]; reload: () => void }) {
  const subCount = (id: number): number => all.filter(x => x.parent_id === id && x.trashed).reduce((n, x) => n + 1 + subCount(x.id), 0);
  const subLabel = (id: number) => { const n = subCount(id); return n ? `${n} ${n === 1 ? 'subpage' : 'subpages'}` : ''; };
  const [pending, setPending] = useState<Page | null>(null);
  const [emptying, setEmptying] = useState(false);
  const total = all.filter(p => p.trashed > 0).length; // pages and their subpages
  return (
    <div className="doc">
      <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}><h1 style={{ margin: 0 }} className="grow">Trash</h1>
        {pages.length > 0 && <button className="btn danger" onClick={() => setEmptying(true)}><Icon name="trash" size={15} />Empty Trash</button>}</div>
      <p className="muted">{`Deleted pages rest here for ${TRASH_DAYS} days, then they are removed for good.`}</p>
      {pages.length === 0 && <div className="empty">Trash is empty.</div>}
      {pages.map(p => (
        <div key={p.id} className="task">
          {p.icon ? <span className="emoji">{p.icon}</span> : <Icon name="file" size={17} />}<span className="grow">{p.title || 'Untitled'}{subLabel(p.id) && <span className="muted"> and {subLabel(p.id)}</span>}</span>
          <span className="muted small" style={{ whiteSpace: 'nowrap' }}>{daysLeft(p.trashed_at) === 0 ? 'Removed soon' : `${daysLeft(p.trashed_at)} ${daysLeft(p.trashed_at) === 1 ? 'day' : 'days'} left`}</span>
          <button className="btn" onClick={async () => { await restorePage(p.id); reload(); }}>Restore</button>
          <button className="btn danger" onClick={() => setPending(p)}>Delete</button>
        </div>))}
      {emptying && <Confirm title="Empty Trash?" message={`All ${total} ${total === 1 ? 'page' : 'pages'} in the Trash will be removed for good. This can't be undone.`} confirmLabel="Empty Trash"
        onCancel={() => setEmptying(false)} onConfirm={async () => { await emptyTrash(); setEmptying(false); reload(); }} />}
      {pending && <Confirm title="Delete permanently?" message={`“${pending.title || 'Untitled'}”${subLabel(pending.id) ? ` and its ${subLabel(pending.id)}` : ''} will be removed for good. This can't be undone.`} confirmLabel="Delete"
        onCancel={() => setPending(null)} onConfirm={async () => { await deletePageForever(pending.id); setPending(null); reload(); }} />}
    </div>
  );
}
