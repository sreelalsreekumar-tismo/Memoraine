import { useEffect } from 'react';
import { useEscape } from './useEscape';

/** Themed replacement for window.confirm(). Enter confirms, Esc cancels. */
export default function Confirm({ title, message, confirmLabel = 'Delete', danger = true, onConfirm, onCancel }:
  { title: string; message: string; confirmLabel?: string; danger?: boolean; onConfirm: () => void; onCancel: () => void }) {
  useEscape(onCancel);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Enter') { e.preventDefault(); onConfirm(); } }; // preventDefault: the focused button must not also click
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [onConfirm]);
  return (
    <div className="overlay" onMouseDown={onCancel}>
      <div className="modal form confirm" role="alertdialog" aria-label={title} onMouseDown={e => e.stopPropagation()}>
        <h3>{title}</h3>
        <p className="muted" style={{ margin: 0 }}>{message}</p>
        <div className="addrow">
          <span className="spacer" />
          <button className="btn" onClick={onCancel}>Cancel</button>
          <button className={'btn ' + (danger ? 'danger solid' : 'primary')} autoFocus onClick={onConfirm}>{confirmLabel}</button>
        </div>
      </div>
    </div>
  );
}
