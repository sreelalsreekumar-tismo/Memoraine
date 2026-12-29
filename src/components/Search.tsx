import { useEffect, useRef, useState } from 'react';
import { db, WRITTEN, Page, Task, dayLabel, iso, shortDay } from '../api';
import { tagLike } from '../tags';
import type { View } from '../App';
import { Icon } from './Icons';

export type Action = { label: string; keys?: string; run: () => void };
type Hit = { kind: 'page'; page: Page } | { kind: 'task'; task: Task } | { kind: 'action'; action: Action };

export default function Search({ close, open, actions, initial = '' }: { close: () => void; open: (v: View) => void; actions: Action[]; initial?: string }) {
  const [q, setQ] = useState(initial);
  const [hits, setHits] = useState<Hit[]>([]);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    let live = true;
    const like = `%${q.replace(/[\\%_]/g, '\\$&')}%`; // typed % and _ are plain characters, not wildcards
    const cmd = q.startsWith('>'), needle = (cmd ? q.slice(1) : q).trim().toLowerCase();
    // a leading > lists only actions; otherwise an action shows up below the results when what you typed matches its name
    const acts = actions.filter(a => cmd ? a.label.toLowerCase().includes(needle) : needle.length >= 2 && a.label.toLowerCase().includes(needle)).map(action => ({ kind: 'action', action }) as Hit);
    if (cmd) { setHits(acts); setSel(0); return; }
    if (/^#\S/.test(q)) { // #tag lists the pages with that tag
      db.all("SELECT id,title,icon,kind,day,tags,'' AS text FROM pages WHERE trashed=0 AND COALESCE(kind,'')='' AND tags LIKE ? ESCAPE '\\' ORDER BY updated_at DESC LIMIT 30", [tagLike(q.slice(1))]).then(p => { if (live) { setHits((p as Page[]).map(page => ({ kind: 'page', page }) as Hit)); setSel(0); } });
      return () => { live = false; };
    }
    (async () => {
      const pages = await db.all("SELECT id,title,icon,kind,day,substr(text,1,100) AS text FROM pages WHERE trashed=0 AND (title LIKE ? ESCAPE '\\' OR text LIKE ? ESCAPE '\\') AND (COALESCE(kind,'')!='daily' OR " + WRITTEN + ") ORDER BY updated_at DESC LIMIT 12", [like, like]) as Page[];
      // tasks only show once you type something (an empty box lists recent pages)
      const tasks = q.trim() ? await db.all("SELECT * FROM tasks WHERE title LIKE ? ESCAPE '\\' OR notes LIKE ? ESCAPE '\\' ORDER BY status='done', due IS NULL, due LIMIT 8", [like, like]) as Task[] : [];
      if (!live) return;
      setHits([...pages.map(page => ({ kind: 'page', page }) as Hit), ...tasks.map(task => ({ kind: 'task', task }) as Hit), ...acts]);
      setSel(0);
    })();
    return () => { live = false; };
  }, [q]); // eslint-disable-line react-hooks/exhaustive-deps -- actions are rebuilt every render; only typing should search

  const go = (h?: Hit) => { if (!h) return; if (h.kind === 'action') { close(); h.action.run(); return; } if (h.kind === 'page') open({ kind: 'page', id: h.page.id }); else open({ kind: 'tasks', q: q.trim() }); };
  const firstTask = hits.findIndex(h => h.kind === 'task');
  const firstPage = hits.findIndex(h => h.kind === 'page');
  const firstAction = hits.findIndex(h => h.kind === 'action');
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal" onMouseDown={e => e.stopPropagation()}>
        <input className="q" ref={ref} value={q} placeholder="Search pages and tasks… (type > for actions)" aria-label="Search" onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') { e.preventDefault(); close(); } // preventDefault: the key is used up, so it does not also leave focus mode
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, hits.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') go(hits[sel]);
          }} />
        {hits.map((h, i) => (
          <div key={h.kind + (h.kind === 'page' ? h.page.id : h.kind === 'task' ? h.task.id : h.action.label)}>
            {i === firstPage && <div className="search-sec">Pages</div>}
            {i === firstTask && <div className="search-sec">Tasks</div>}
            {i === firstAction && <div className="search-sec">Actions</div>}
            <div className={'row link' + (i === sel ? ' sel' : '')} onMouseEnter={() => setSel(i)} onClick={() => go(h)}>
              {h.kind === 'page'
                ? <>{h.page.kind === 'daily' ? <Icon name="calendar" /> : h.page.icon ? <span className="emoji">{h.page.icon}</span> : <Icon name="file" />}
                    <span className="grow ell"><b>{h.page.kind === 'daily' && h.page.day ? 'Daily note, ' + dayLabel(h.page.day, false) : h.page.title || 'Untitled'}</b> <span className="muted">{h.page.text}</span></span></>
                : h.kind === 'action'
                ? <><Icon name="plus" /><span className="grow ell"><b>{h.action.label}</b></span>{h.action.keys && <span className="kbd">{h.action.keys}</span>}</>
                : <><Icon name="tasks" />
                    <span className={'grow ell' + (h.task.status === 'done' ? ' done' : '')}><b>{h.task.title}</b></span>
                    {h.task.due && <span className="tag">{shortDay(h.task.due.slice(0, 10), iso(new Date()))}</span>}
                    {h.task.status === 'done' && <span className="tag">Done</span>}</>}
            </div>
          </div>))}
        {hits.length === 0 && <div className="muted pad">{q.trim() ? `Nothing found for “${q.trim()}”.` : 'No pages yet.'}</div>}
        {!(window as any).__mobile && <div className="searchfoot"><span>Up and Down to choose</span><span>Enter to open</span><span>Esc to close</span></div>}
      </div>
    </div>
  );
}
