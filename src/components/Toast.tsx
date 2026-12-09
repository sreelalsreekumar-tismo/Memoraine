import { useEffect, useRef } from 'react';

export type ToastMsg = { id: number; text: string; undo?: () => void };

/** A small message at the bottom with an optional Undo. Announced to screen readers; fades away after 8 seconds. */
export default function Toast({ toast, close }: { toast: ToastMsg | null; close: () => void }) {
  const closeRef = useRef(close); closeRef.current = close; // the parent passes a new function every render; do not restart the timer for that
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => closeRef.current(), 8000);
    return () => clearTimeout(t);
  }, [toast]);
  return (
    <div className="toast-wrap" role="status" aria-live="polite">
      {toast && <div className="toast" key={toast.id}>
        <span>{toast.text}</span>
        {toast.undo && <button className="btn" onClick={() => { toast.undo!(); close(); }}>Undo</button>}
        <button className="toast-x" aria-label="Dismiss" onClick={close}>×</button>
      </div>}
    </div>
  );
}
