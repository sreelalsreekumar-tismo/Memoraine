import { useEffect, useState } from 'react';
import { db } from '../api';

export type Prefs = { theme: 'light' | 'dark' | 'auto'; font: 'serif' | 'sans'; size: 'S' | 'M' | 'L'; width: 'narrow' | 'normal' | 'wide' | 'full'; eyeRest: boolean };
export const DEFAULT_PREFS: Prefs = { theme: 'auto', font: 'serif', size: 'M', width: 'normal', eyeRest: false };

export default function Settings({ prefs, set }: { prefs: Prefs; set: (p: Partial<Prefs>) => void }) {
  const [auto, setAuto] = useState(false);
  useEffect(() => { db.getAutostart().then(setAuto); }, []);
  const seg = <K extends keyof Prefs>(key: K, opts: [Prefs[K], string][]) => (
    <div className="seg" style={{ margin: 0 }}>{opts.map(([v, label]) => <button key={String(v)} className={prefs[key] === v ? 'on' : ''} onClick={() => set({ [key]: v } as Partial<Prefs>)}>{label}</button>)}</div>);
  return (
    <div className="doc">
      <h1>Settings</h1>
      <p className="muted" style={{ margin: 0 }}>Make Memoraine comfortable for long working days.</p>
      <h3>Appearance</h3>
      <div className="setting"><div className="info"><b>Theme</b><span>Auto uses the warm Evening theme after 7 PM.</span></div>{seg('theme', [['light', 'Light'], ['dark', 'Evening'], ['auto', 'Auto']])}</div>
      <div className="setting"><div className="info"><b>Editor font</b><span>Serif reads like a book; Sans is more compact.</span></div>{seg('font', [['serif', 'Serif'], ['sans', 'Sans']])}</div>
      <div className="setting"><div className="info"><b>Text size</b></div>{seg('size', [['S', 'Small'], ['M', 'Medium'], ['L', 'Large']])}</div>
      <div className="setting"><div className="info"><b>Page width</b><span>Applies to every screen. Full uses all the space; narrower lines are easier to read.</span></div>{seg('width', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Full']])}</div>
      <h3>Wellbeing</h3>
      <div className="setting"><div className="info"><b>Eye-rest reminder</b><span>Every 20 minutes, a gentle nudge to look away for 20 seconds.</span></div>
        <input type="checkbox" className="switch" checked={prefs.eyeRest} onChange={e => set({ eyeRest: e.target.checked })} /></div>
      <h3>System</h3>
      <div className="setting"><div className="info"><b>Start with Windows</b><span>Runs quietly in the tray so reminders always fire.</span></div>
        <input type="checkbox" className="switch" checked={auto} onChange={async e => setAuto(await db.setAutostart(e.target.checked))} /></div>
      <h3>Shortcuts</h3>
      <div className="kbds">
        <span><span className="kbd">Ctrl N</span></span><span>New page</span>
        <span><span className="kbd">Ctrl K</span></span><span>Search</span>
        <span><span className="kbd">Ctrl J</span></span><span>Show or hide the Today panel</span>
        <span><span className="kbd">Ctrl Shift F</span></span><span>Focus mode (Esc to leave)</span>
        <span><span className="kbd">Drag</span></span><span>Drag the edge of the page list or Today panel to resize (double-click resets)</span>
        <span><span className="kbd">/</span></span><span>Insert blocks while writing</span>
      </div>
    </div>
  );
}
