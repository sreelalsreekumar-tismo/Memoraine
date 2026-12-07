import { useEffect, useRef, useState } from 'react';
import { db, Page } from '../api';
import type { View } from '../App';

export default function Search({ close, open }: { close: () => void; open: (v: View) => void }) {
  const [q, setQ] = useState('');
  const [res, setRes] = useState<Page[]>([]);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => { ref.current?.focus(); }, []);
  useEffect(() => {
    const like = `%${q}%`;
    db.all('SELECT id,title,icon,substr(text,1,120) AS text FROM pages WHERE trashed=0 AND (title LIKE ? OR text LIKE ?) ORDER BY updated_at DESC LIMIT 20', [like, like]).then(r => setRes(r as Page[]));
  }, [q]);
  return (
    <div className="overlay" onClick={close}>
      <div className="modal" onClick={e => e.stopPropagation()}>
        <input ref={ref} value={q} placeholder="Search pages…" onChange={e => setQ(e.target.value)}
          onKeyDown={e => { if (e.key === 'Escape') close(); if (e.key === 'Enter' && res[0]) open({ kind: 'page', id: res[0].id }); }} />
        {res.map(r => <div key={r.id} className="row link" onClick={() => open({ kind: 'page', id: r.id })}>
          {r.icon || '📄'} <b>{r.title || 'Untitled'}</b> <span className="muted"> {r.text}</span></div>)}
        {res.length === 0 && <div className="muted pad">No results</div>}
      </div>
    </div>
  );
}
