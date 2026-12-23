import { useEffect, useRef, useState } from 'react';
import { db } from '../api';
import { clock } from '../timeblock';

export type FocusStart = { id: number; title: string; minutes: number };
/** A small timer pill at the bottom of the window. The minutes you stayed with the task are added to it, and a pop-up says when to take a break. */
export default function FocusPill() {
  const [job, setJob] = useState<(FocusStart & { end: number }) | null>(null), [, tick] = useState(0);
  const ref = useRef(job); ref.current = job;
  useEffect(() => {
    const on = (e: Event) => { const d = (e as CustomEvent<FocusStart>).detail; if (!ref.current) setJob({ ...d, end: Date.now() + d.minutes * 60000 }); };
    window.addEventListener('memoraine:focus', on); return () => window.removeEventListener('memoraine:focus', on);
  }, []);
  const finish = async (j: FocusStart & { end: number }, done: boolean) => {
    const mins = done ? j.minutes : Math.floor((j.minutes * 60000 - (j.end - Date.now())) / 60000);
    setJob(null);
    if (mins > 0) { await db.run('UPDATE tasks SET spent=COALESCE(spent,0)+? WHERE id=?', [mins, j.id]); window.dispatchEvent(new Event('memoraine:data')); }
    if (done) db.toast({ title: 'Focus session done 🎉', sub: `${mins} min on “${j.title}”. Take a 5-minute break.`, icon: '⏱️' });
  };
  useEffect(() => {
    if (!job) return;
    const t = setInterval(() => { if (Date.now() >= job.end) finish(job, true); else tick(n => n + 1); }, 500);
    return () => clearInterval(t);
  }, [job]);
  if (!job) return null;
  return (
    <div className="focus-pill" role="timer">
      <span className="fp-time">{clock((job.end - Date.now()) / 1000)}</span>
      <span className="fp-title">{job.title}</span>
      <button className="btn" onClick={() => finish(job, false)}>Stop</button>
    </div>);
}
