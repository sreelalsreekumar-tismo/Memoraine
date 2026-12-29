import { Select } from './Pickers';

export const WEEKDAYS = [[1, 'Mon'], [2, 'Tue'], [3, 'Wed'], [4, 'Thu'], [5, 'Fri'], [6, 'Sat'], [0, 'Sun']] as const;
const BASE = [{ value: '', label: 'No repeat' }, { value: 'daily', label: 'Every day' }, { value: 'days:1,2,3,4,5', label: 'Weekdays (Mon–Fri)' }, { value: 'weekly', label: 'Every week' }, { value: 'monthly', label: 'Every month' }, { value: 'yearly', label: 'Every year' }, { value: 'days:', label: 'Choose days…' }];
export const repeatLabel = (r: string) => {
  if (!r) return '';
  if (!r.startsWith('days:')) return r;
  const set = new Set(r.slice(5).split(',').map(Number)), names = WEEKDAYS.filter(([n]) => set.has(n)).map(([, l]) => l);
  return set.size === 5 && [1, 2, 3, 4, 5].every(n => set.has(n)) ? 'weekdays' : names.join(' ');
};
/** Repeat chooser: none / daily / weekdays / weekly / monthly / yearly, or any mix of days of the week (Mon Wed Fri…). daysOnly: just every day, Mon–Fri or chosen days (for nudges). */
export default function RepeatPicker({ value, onChange, className, daysOnly }: { value: string; onChange: (v: string) => void; className?: string; daysOnly?: boolean }) {
  const custom = value.startsWith('days:') && value !== 'days:1,2,3,4,5', picked = new Set(value.startsWith('days:') ? value.slice(5).split(',').filter(Boolean).map(Number) : []);
  const toggle = (n: number) => { const s = new Set(picked); s.has(n) ? s.delete(n) : s.add(n); const a = [...s].sort((x, y) => x - y); onChange(a.length === 7 ? 'daily' : 'days:' + a.join(',')); };
  return (
    <span className="repeat-picker">
      <Select value={custom ? 'days:' : value} options={daysOnly ? BASE.filter(o => o.value === 'daily' || o.value.startsWith('days:')) : BASE} onChange={v => onChange(v === 'days:' ? 'days:1,3,5' : v)} className={className} />
      {custom && <span className="daychips" role="group" aria-label="Repeat on these days">{WEEKDAYS.map(([n, l]) => <button type="button" key={n} className={picked.has(n) ? 'on' : ''} aria-pressed={picked.has(n)} onClick={() => toggle(n)}>{l}</button>)}</span>}
    </span>);
}
