import { useEffect, useRef, useState } from 'react';
import { db, Page } from '../api';
import type { View } from '../App';
import { Icon } from './Icons';

export default function Search({ close, open }: { close: () => void; open: (v: View) => void }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Page[]>([]);
  const [sel, setSel] = useState(0);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const like = `%${q}%`;
    db.all('SELECT id,title,icon,substr(text,1,100) AS text FROM pages WHERE trashed=0 AND (title LIKE ? OR text LIKE ?) ORDER BY updated_at DESC LIMIT 20', [like, like]).then(r => { setRes(r as Page[]); setSel(0); });
  }, [q]);
  const go = (p?: Page) => p && open({ kind: 'page', id: p.id });
  return (
    <div className="overlay" onClick={close}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <input className="q" ref={ref} value={q} placeholder="Search pages…" onChange={e => setQ(e.target.value)}
          onKeyDown={e => {
            if (e.key === 'Escape') close();
            if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, res.length - 1)); }
            if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)); }
            if (e.key === 'Enter') go(res[sel]);
          }} />
        {res.map((r, i) => (
          <div key={r.id} className={'row link' + (i === sel ? ' sel' : '')} onMouseEnter={() => setSel(i)} onClick={() => go(r)}>
            {r.icon ? <span className="emoji">{r.icon}</span> : <Icon name="file" />}
            <span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <b>{r.title || 'Untitled'}</b> <span className="muted">{r.text}</span></span>
          </div>))}
        {res.length === 0 && <div className="muted pad">No results</div>}
      </div>
    </div>
  );
}
