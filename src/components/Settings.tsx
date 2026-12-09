import { useEffect, useState } from 'react';
import { db, IcsStatus } from '../api';
import { Select } from './Pickers';

export type Prefs = { theme: 'light' | 'dark' | 'auto'; font: 'serif' | 'sans'; size: 'S' | 'M' | 'L'; width: 'narrow' | 'normal' | 'wide' | 'full'; eyeRest: boolean };
export const DEFAULT_PREFS: Prefs = { theme: 'auto', font: 'serif', size: 'M', width: 'normal', eyeRest: false };

export default function Settings({ prefs, set }: { prefs: Prefs; set: (p: Partial<Prefs>) => void }) {
  const [auto, setAuto] = useState(false);
  useEffect(() => { db.getAutostart().then(setAuto); }, []);
  const [ics, setIcs] = useState<IcsStatus | null>(null), [url, setUrl] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { db.ics.status().then(setIcs); }, []);
  const [mcp, setMcp] = useState<{ script: string; exe: string; packaged: boolean } | null>(null), [copied, setCopied] = useState(false);
  useEffect(() => { db.mcpInfo().then(setMcp); }, []);
  // the installed app runs the server itself (Electron as Node), so no separate Node or project folder is needed
  const mcpCmd = !mcp ? '' : mcp.packaged ? `claude mcp add memoraine --scope user -e ELECTRON_RUN_AS_NODE=1 -- "${mcp.exe}" "${mcp.script}"` : `claude mcp add memoraine -- node "${mcp.script}"`;
  const [popups, setPopups] = useState(true);
  useEffect(() => { db.settings.get().then(s => setPopups(s.popups)); }, []);
  const run = async (p: Promise<IcsStatus>) => { setBusy(true); try { setIcs(await p); } finally { setBusy(false); } };
  const connect = () => run(db.ics.set(url)).then(() => setUrl(''));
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
      <h3>Reminders</h3>
      <div className="setting"><div className="info"><b>Pop-up reminders</b><span>Event and task reminders drop in at the top of the screen, even when Memoraine is closed to the tray and another app is in front. Turn off to stop them all.</span></div>
        <input type="checkbox" className="switch" checked={popups} onChange={async e => setPopups((await db.settings.set({ popups: e.target.checked })).popups)} /></div>
      <h3>Google Calendar</h3>
      {ics?.connected ? (<>
        <div className="setting"><div className="info"><b>Connected</b>
          <span>{ics.error ? <span className="err">{ics.error}</span> : `${ics.count} events shown, read-only. Last updated ${ics.last ? new Date(ics.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'just now'}; refreshes every 15 minutes.`}</span></div>
          <span style={{ display: 'flex', gap: 6 }}>
            <button className="btn" disabled={busy} onClick={() => run(db.ics.sync())}>{busy ? 'Updating…' : 'Update now'}</button>
            <button className="btn danger" disabled={busy} onClick={() => run(db.ics.remove())}>Disconnect</button></span></div>
        <div className="setting"><div className="info"><b>Pop-up before Google events</b><span>How early the reminder pill appears. All-day events remind you at 9:00.</span></div>
          <Select value={ics.reminder ?? 10} options={[-1, 0, 5, 10, 15, 30].map(m => ({ value: m, label: m < 0 ? 'Off' : m ? m + ' min before' : 'At start' }))} onChange={m => run(db.ics.setReminder(m))} /></div>
      </>) : (
        <div className="setting" style={{ flexDirection: 'column', alignItems: 'stretch', gap: 8 }}>
          <div className="info"><b>Show your Google Calendar events</b>
            <span>In Google Calendar open Settings → your calendar → Integrate calendar → copy the <i>Secret address in iCal format</i> and paste it here. No sign-in needed; anyone with that address can read your calendar, so keep it private.</span></div>
          <div style={{ display: 'flex', gap: 6 }}>
            <input style={{ flex: 1 }} type="password" placeholder="https://calendar.google.com/calendar/ical/…/basic.ics" value={url} onChange={e => setUrl(e.target.value)} onKeyDown={e => e.key === 'Enter' && url.trim() && connect()} />
            <button className="btn primary" disabled={busy || !url.trim()} onClick={connect}>{busy ? 'Connecting…' : 'Connect'}</button></div>
          {ics?.error && <span className="small err">{ics.error}</span>}
        </div>
      )}
      <h3>Claude Code</h3>
      <div className="setting"><div className="info"><b>Let Claude Code use your notes</b>
        <span>Run this once in a terminal. Claude can then search and read your notes, and add notes, tasks and events. It cannot delete anything.</span></div></div>
      <div className="mcpcmd"><code>{mcpCmd}</code>
        <button className="btn" onClick={() => navigator.clipboard.writeText(mcpCmd).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied' : 'Copy'}</button></div>
      <h3>System</h3>
      <div className="setting"><div className="info"><b>Start with Windows</b><span>Runs quietly in the tray so reminders always fire.</span></div>
        <input type="checkbox" className="switch" checked={auto} onChange={async e => setAuto(await db.setAutostart(e.target.checked))} /></div>
      <h3>Shortcuts</h3>
      <div className="kbds">
        <span><span className="kbd">Ctrl N</span></span><span>New page</span>
        <span><span className="kbd">Ctrl K</span></span><span>Search</span>
        <span><span className="kbd">Ctrl D</span></span><span>Open today's daily note</span>
        <span><span className="kbd">Ctrl J</span></span><span>Show or hide the Today panel</span>
        <span><span className="kbd">Ctrl Shift F</span></span><span>Focus mode (Esc to leave)</span>
        <span><span className="kbd">Drag</span></span><span>Drag the edge of the page list or Today panel to resize (double-click resets)</span>
        <span><span className="kbd">/</span></span><span>Insert blocks while writing</span>
        <span><span className="kbd">&gt; Space</span></span><span>Start a toggle list (also Ctrl Alt 7, or the ▸ button on selected text)</span>
      </div>
    </div>
  );
}
