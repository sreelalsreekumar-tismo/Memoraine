import { useEffect, useRef } from 'react';

const open = () => document.querySelectorAll('.overlay').length;

/** Escape closes a dialog, wherever the focus is, but only the one on top. An open drop-down inside it takes the first Escape for itself. */
export function useEscape(close?: () => void) {
  const depth = useRef(0);
  useEffect(() => { depth.current = open(); }, []); // how many dialogs there are with this one
  useEffect(() => {
    if (!close) return;
    let onTop = false;
    const before = (e: KeyboardEvent) => { if (e.key === 'Escape') onTop = open() <= depth.current; }; // looked up first: a dialog above this one may close on the same key
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape' && onTop && !e.defaultPrevented) { e.preventDefault(); close(); } };
    window.addEventListener('keydown', before, true); window.addEventListener('keydown', k);
    return () => { window.removeEventListener('keydown', before, true); window.removeEventListener('keydown', k); };
  }, [close]);
}
