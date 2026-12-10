import { useEffect, useState } from 'react';
import { normalizeHref } from '../links';

/** Add or edit a link: the words that show, and where they go. Enter saves, Esc cancels. */
export default function LinkDialog({ text: t0, href: h0, editing, onSave, onRemove, onCancel }:
  { text: string; href: string; editing: boolean; onSave: (text: string, href: string) => void; onRemove: () => void; onCancel: () => void }) {
  const [text, setText] = useState(t0), [href, setHref] = useState(h0), [bad, setBad] = useState(false);
  const save = () => { const h = normalizeHref(href); if (!h) { setBad(true); return; } onSave(text.trim() || href.trim(), h); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onCancel]);
  const enter = (e: React.KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
  return (
    <div className="overlay" onMouseDown={onCancel}>
      <div className="modal form linkdlg" role="dialog" aria-label={editing ? 'Edit link' : 'Add link'} onMouseDown={e => e.stopPropagation()}>
        <h3>{editing ? 'Edit link' : 'Add link'}</h3>
        <input aria-label="Text to show" placeholder="Text to show (optional)" value={text} onChange={e => setText(e.target.value)} onKeyDown={enter} />
        <input aria-label="Link address" placeholder="Address, like https://example.com" autoFocus={!h0} value={href} onChange={e => { setHref(e.target.value); setBad(false); }} onKeyDown={enter} />
        {bad && <div className="muted" role="alert" style={{ color: 'var(--danger, #c0392b)' }}>That does not look like a web address. Try https://example.com</div>}
        <div className="addrow">
          {editing && <button className="btn danger" onClick={onRemove}>Remove link</button>}
          <span className="spacer" />
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className="btn primary" onClick={save}>{editing ? 'Save' : 'Add link'}</button>
        </div>
      </div>
    </div>
  );
}
