import { ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { iso, addDays } from '../api';
import { Icon } from './Icons';

/** Floating panel anchored under a trigger. Rendered in a portal so modals never clip it. */
export function Popover({ anchor, onClose, children }: { anchor: HTMLElement | null; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; minWidth: number } | null>(null);
  useLayoutEffect(() => {
    if (!anchor || !ref.current) return;
    const r = anchor.getBoundingClientRect(), h = ref.current.offsetHeight, w = ref.current.offsetWidth;
    let top = r.bottom + 6; if (top + h > window.innerHeight - 8) top = Math.max(8, r.top - h - 6); // flip up near the bottom
    setPos({ left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), top, minWidth: r.width });
  }, [anchor]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    window.addEventListener('keydown', k, true); return () => window.removeEventListener('keydown', k, true);
  }, [onClose]);
  return createPortal(
    <>
      <div className="pop-back" onMouseDown={onClose} />
      <div ref={ref} className="pop" style={pos ?? { left: 0, top: 0, visibility: 'hidden' }}>{children}</div>
    </>, document.body);
}

export type Opt<T> = { value: T; label: string };

/** Themed dropdown with keyboard support (↑ ↓ Enter Esc). */
export function Select<T extends string | number>({ value, options, onChange, placeholder, disabled, className, openAt }:
  { openAt?: T; /* where the list opens while nothing is chosen */ value: T; options: Opt<T>[]; onChange: (v: T) => void; placeholder?: string; disabled?: boolean; className?: string }) {
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const cur = options.find(o => o.value === value);
  const show = () => { const at = (v?: T) => options.findIndex(o => o.value === v); setHi(Math.max(0, at(value) < 0 ? at(openAt) : at(value))); setOpen(true); };
  const pick = (o: Opt<T>) => { onChange(o.value); setOpen(false); btn.current?.focus(); };
  useEffect(() => { if (open) list.current?.querySelector('.hi')?.scrollIntoView({ block: 'nearest' }); }, [open, hi]);
  return (
    <>
      <button ref={btn} type="button" disabled={disabled} className={'sel-btn ' + (className ?? '') + (open ? ' open' : '')}
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={e => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (!open) show(); else setHi(h => (h + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length); }
          else if ((e.key === 'Enter' || e.key === ' ') && open) { e.preventDefault(); pick(options[hi]); }
        }}>
        <span className={'grow' + (cur ? '' : ' muted')}>{cur ? cur.label : placeholder ?? 'Select'}</span>
        <Icon name="down" size={14} />
      </button>
      {open && <Popover anchor={btn.current} onClose={() => setOpen(false)}>
        <div className="menu" ref={list} style={{ minWidth: btn.current?.offsetWidth }}>
          {options.map((o, i) => (
            <div key={String(o.value)} className={'mopt' + (o.value === value ? ' on' : '') + (i === hi ? ' hi' : '')}
              onMouseEnter={() => setHi(i)} onClick={() => pick(o)}>
              <span className="grow">{o.label}</span>{o.value === value && <span className="tick">✓</span>}
            </div>))}
        </div>
      </Popover>}
    </>
  );
}

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const parse = (v: string) => new Date(v.slice(0, 10) + 'T00:00:00');

/** Themed calendar popup. Value is "YYYY-MM-DD" or "". */
export function DatePicker({ value, onChange, placeholder = 'No date', clearable = true }:
  { value: string; onChange: (v: string) => void; placeholder?: string; clearable?: boolean }) {
  const btn = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const [view, setView] = useState(new Date());
  const today = iso(new Date());
  const show = () => { const d = value ? parse(value) : new Date(); setView(new Date(d.getFullYear(), d.getMonth(), 1)); setOpen(true); };
  const first = new Date(view.getFullYear(), view.getMonth(), 1);
  const start = addDays(first, -((first.getDay() + 6) % 7)); // Monday first, same as the Calendar page
  const cells = Array.from({ length: 42 }, (_, i) => addDays(start, i));
  const set = (v: string) => { onChange(v); setOpen(false); btn.current?.focus(); };
  return (
    <>
      <button ref={btn} type="button" className={'sel-btn date' + (open ? ' open' : '')} onClick={() => (open ? setOpen(false) : show())}>
        <Icon name="calendar" size={15} />
        <span className={'grow' + (value ? '' : ' muted')}>{value ? parse(value).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : placeholder}</span>
      </button>
      {open && <Popover anchor={btn.current} onClose={() => setOpen(false)}>
        <div className="datepop">
          <div className="dp-head">
            <b className="grow">{MONTHS[view.getMonth()]} {view.getFullYear()}</b>
            <button type="button" className="iconbtn" aria-label="Previous month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() - 1, 1))}><Icon name="left" size={16} /></button>
            <button type="button" className="iconbtn" aria-label="Next month" onClick={() => setView(new Date(view.getFullYear(), view.getMonth() + 1, 1))}><Icon name="right" size={16} /></button>
          </div>
          <div className="dp-grid dp-dow">{['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => <span key={d}>{d}</span>)}</div>
          <div className="dp-grid">
            {cells.map(d => {
              const k = iso(d);
              return <button type="button" key={k} className={'dp-day' + (d.getMonth() !== view.getMonth() ? ' out' : '') + (k === today ? ' today' : '') + (k === value.slice(0, 10) ? ' sel' : '')}
                onClick={() => set(k)}>{d.getDate()}</button>;
            })}
          </div>
          <div className="dp-foot">
            {clearable && value ? <button type="button" className="btn ghost" onClick={() => set('')}>Clear</button> : <span />}
            <button type="button" className="btn ghost" onClick={() => set(today)}>Today</button>
          </div>
        </div>
      </Popover>}
    </>
  );
}

/** Quarter-hour time choices (keeps an odd existing value such as 09:07 selectable). */
export function timeOptions(current?: string, allowNone = false): Opt<string>[] {
  const o: Opt<string>[] = [];
  for (let h = 0; h < 24; h++) for (let m = 0; m < 60; m += 15) { const t = `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`; o.push({ value: t, label: t }); }
  if (current && !o.some(x => x.value === current)) { o.push({ value: current, label: current }); o.sort((a, b) => a.value.localeCompare(b.value)); }
  return allowNone ? [{ value: '', label: 'No time' }, ...o] : o;
}

/** Date + time editor for values like "2026-12-08T09:30" (or just the date when allDay). */
export function DateTimeField({ value, onChange, allDay }: { value: string; onChange: (v: string) => void; allDay?: boolean }) {
  const date = value.slice(0, 10), time = value.slice(11, 16) || '09:00';
  return (
    <div className="dt-field">
      <DatePicker value={date} clearable={false} onChange={d => onChange(allDay ? d : `${d}T${time}`)} />
      {!allDay && <Select value={time} options={timeOptions(time)} onChange={t => onChange(`${date}T${t}`)} />}
    </div>
  );
}
