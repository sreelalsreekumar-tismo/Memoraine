import { useEffect, useState } from 'react';

/**
 * Themed tooltips for every element with a `title` attribute.
 * The native title is moved to `data-title` on first hover so the plain Windows tooltip never shows.
 */
export default function Tooltip() {
  const [tip, setTip] = useState<{ text: string; x: number; top: number; bottom: number } | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>, current: HTMLElement | null = null;
    const hide = () => { clearTimeout(timer); current = null; setTip(null); };
    const over = (e: MouseEvent) => {
      const el = (e.target as HTMLElement).closest?.('[title],[data-title]') as HTMLElement | null;
      if (!el || el === current) return;
      hide(); current = el;
      if (el.hasAttribute('title')) {
        // keep the accessible name of icon-only buttons
        if (!el.hasAttribute('aria-label') && !el.textContent?.trim()) el.setAttribute('aria-label', el.getAttribute('title')!);
        el.setAttribute('data-title', el.getAttribute('title')!); el.removeAttribute('title');
      }
      timer = setTimeout(() => {
        const text = el.getAttribute('data-title'); if (!text || !el.isConnected) return; // the element went away while we waited
        const r = el.getBoundingClientRect();
        setTip({ text, x: r.left + r.width / 2, top: r.top, bottom: r.bottom });
      }, 450);
    };
    const out = (e: MouseEvent) => { if (current && !current.contains(e.relatedTarget as Node)) hide(); };
    document.addEventListener('mouseover', over); document.addEventListener('mouseout', out);
    document.addEventListener('mousedown', hide); document.addEventListener('keydown', hide); document.addEventListener('scroll', hide, true);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('mouseover', over); document.removeEventListener('mouseout', out);
      document.removeEventListener('mousedown', hide); document.removeEventListener('keydown', hide); document.removeEventListener('scroll', hide, true);
    };
  }, []);
  if (!tip) return null;
  const below = tip.bottom + 40 < window.innerHeight; // flip above near the bottom edge
  return <div className="tip" role="tooltip" style={{ left: Math.max(70, Math.min(tip.x, window.innerWidth - 70)), top: below ? tip.bottom + 8 : tip.top - 8, transform: below ? 'translateX(-50%)' : 'translate(-50%,-100%)' }}>{tip.text}</div>;
}
