import { useEffect, useState } from 'react';
import { listVersions, restoreVersion, Version, emitPageChanged } from '../api';

const plain = (html: string) => html.replace(/<\/(p|h[1-6]|li|div|tr)>/g, '\n').replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/\n{3,}/g, '\n\n').trim();
const when = (v: Version) => new Date((v.saved_at || v.created_at).replace(' ', 'T') + 'Z').toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const label = (s: string) => (s === 'claude' ? 'Before Claude’s change' : s === 'before restore' ? 'Before a restore' : 'Earlier copy');

/** Older copies of a page. Pick one to read it, then Restore (the current text is kept too, so a restore can be undone). */
export default function History({ pageId, close, onRestored }: { pageId: number; close: () => void; onRestored: () => void }) {
  const [list, setList] = useState<Version[] | null>(null), [sel, setSel] = useState<Version | null>(null);
  useEffect(() => { listVersions(pageId).then(l => { setList(l); setSel(l[0] ?? null); }); }, [pageId]);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [close]);
  const restore = async () => { if (!sel) return; if (await restoreVersion(pageId, sel.id)) { emitPageChanged(pageId); onRestored(); close(); } };
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal form history" role="dialog" aria-label="Page history" onMouseDown={e => e.stopPropagation()}>
        <h3>Page history</h3>
        {list && !list.length ? <p className="muted" style={{ margin: 0 }}>No older copies yet. Memoraine keeps one when you start editing a page, and always before Claude changes it.</p> :
          <div className="hist">
            <div className="hist-list" role="listbox" aria-label="Versions">
              {(list ?? []).map(v => (
                <div key={v.id} role="option" aria-selected={sel?.id === v.id} className={'hist-row' + (sel?.id === v.id ? ' sel' : '') + (v.source === 'claude' ? ' claude' : '')} onClick={() => setSel(v)}>
                  <b>{when(v)}</b><span>{label(v.source)}</span>
                </div>))}
            </div>
            <pre className="hist-view" aria-label="Preview">{sel ? plain(sel.content).slice(0, 4000) || '(empty)' : ''}</pre>
          </div>}
        <div className="addrow"><span className="spacer" /><button className="btn" onClick={close}>Close</button>
          <button className="btn primary" disabled={!sel} onClick={restore}>Restore this copy</button></div>
      </div>
    </div>
  );
}
