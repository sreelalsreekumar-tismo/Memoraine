import { useEffect, useState } from 'react';
import { db, IcsStatus, DataFolder } from '../api';
import { Select } from './Pickers';
import { ShortcutList } from './Shortcuts';

const MOBILE = !!(window as any).__mobile; // the phone app has no Google link, Claude Code, start-with-Windows or keyboard shortcuts
export type Prefs = { theme: 'light' | 'dark' | 'auto'; font: 'serif' | 'sans'; size: 'S' | 'M' | 'L'; width: 'narrow' | 'normal' | 'wide' | 'full'; eyeRest: boolean; railLabels: boolean };
export const DEFAULT_PREFS: Prefs = { theme: 'auto', font: 'serif', size: 'M', width: 'normal', eyeRest: false, railLabels: true };

const SECTIONS = ['Appearance', 'Wellbeing', 'Reminders', ...(MOBILE ? [] : ['Google Calendar', 'Claude Code']), 'Backup', ...(MOBILE ? [] : ['System', 'Shortcuts'])];
let last = SECTIONS[0]; // the section that was open, until the app closes

export default function Settings({ prefs, set }: { prefs: Prefs; set: (p: Partial<Prefs>) => void }) {
  const [sec, setSecState] = useState(last);
  const setSec = (s: string) => { last = s; setSecState(s); };
  const [auto, setAuto] = useState(false);
  useEffect(() => { db.getAutostart().then(setAuto); }, []);
  const [ics, setIcs] = useState<IcsStatus | null>(null), [url, setUrl] = useState(''), [busy, setBusy] = useState(false);
  useEffect(() => { db.ics.status().then(setIcs); }, []);
  const [mcp, setMcp] = useState<{ script: string; exe: string; packaged: boolean } | null>(null), [copied, setCopied] = useState(false);
  useEffect(() => { db.mcpInfo().then(setMcp); }, []);
  // the installed app runs the server itself (Electron as Node), so no separate Node or project folder is needed
  const mcpCmd = !mcp ? '' : mcp.packaged ? `claude mcp add memoraine --scope user -e ELECTRON_RUN_AS_NODE=1 -- "${mcp.exe}" "${mcp.script}"` : `claude mcp add memoraine -- node "${mcp.script}"`;
  const [folder, setFolder] = useState<DataFolder | null>(null);
  useEffect(() => { db.dataFolder.info().then(setFolder); }, []);
  const changeFolder = async (p: Promise<DataFolder | null>) => { const next = await p.catch(e => { console.error('data folder', e); return db.dataFolder.info(); }); if (next) setFolder(next); };
  const [popups, setPopups] = useState(true);
  const [taskLead, setTaskLead] = useState(10);
  const [brief, setBrief] = useState(true), [briefTime, setBriefTime] = useState('08:30');
  const [dayTime, setDayTime] = useState('09:00');
  useEffect(() => { db.settings.get().then(s => { setPopups(s.popups); setTaskLead(s.taskLead); setDayTime(s.taskDayTime); setBrief(s.dailyBrief); setBriefTime(s.briefTime); }); }, []);
  const run = async (p: Promise<IcsStatus>) => { setBusy(true); try { setIcs(await p); } finally { setBusy(false); } };
  const connect = () => run(db.ics.set(url)).then(() => setUrl(''));
  const seg = <K extends keyof Prefs>(key: K, opts: [Prefs[K], string][]) => (
    <div className="seg" style={{ margin: 0 }}>{opts.map(([v, label]) => <button key={String(v)} className={prefs[key] === v ? 'on' : ''} onClick={() => set({ [key]: v } as Partial<Prefs>)}>{label}</button>)}</div>);
  return (
    <div className="doc settings">
      <h1>Settings</h1>
      <div className="setcols">
      <nav className="setnav" aria-label="Settings">{SECTIONS.map(s => <button key={s} className={s === sec ? 'on' : ''} aria-current={s === sec ? 'page' : undefined} onClick={() => setSec(s)}>{s}
        {s === 'Backup' && (folder?.fallback || folder?.pending) && <i className="badge" role="img" aria-label="needs attention" />}</button>)}</nav>
      <div className="setbody">
      {sec === 'Appearance' && <><h2>Appearance</h2>
      <div className="setting"><div className="info"><b>Theme</b><span>Auto follows your computer's light or dark setting. Night is the dark theme.</span></div>{seg('theme', [['light', 'Light'], ['dark', 'Night'], ['auto', 'Auto']])}</div>
      <div className="setting"><div className="info"><b>Editor font</b><span>Serif reads like a book; Sans is more compact.</span></div>{seg('font', [['serif', 'Serif'], ['sans', 'Sans']])}</div>
      <div className="setting"><div className="info"><b>Text size</b></div>{seg('size', [['S', 'Small'], ['M', 'Medium'], ['L', 'Large']])}</div>
      <div className="setting"><div className="info"><b>Page width</b><span>Applies to every screen. Full uses all the space; narrower lines are easier to read.</span></div>{seg('width', [['narrow', 'Narrow'], ['normal', 'Normal'], ['wide', 'Wide'], ['full', 'Full']])}</div>
      {!MOBILE && <div className="setting"><div className="info"><b>Labels on the side bar</b><span>Show a short name under each icon. Turn off for a slimmer, quieter bar.</span></div>
        <input type="checkbox" className="switch" checked={prefs.railLabels} onChange={e => set({ railLabels: e.target.checked })} /></div>}
      </>}
      {sec === 'Wellbeing' && <><h2>Wellbeing</h2>
      <div className="setting"><div className="info"><b>Eye-rest reminder</b><span>Every 20 minutes, a gentle nudge to look away for 20 seconds.</span></div>
        <input type="checkbox" className="switch" checked={prefs.eyeRest} onChange={e => set({ eyeRest: e.target.checked })} /></div>
      </>}
      {sec === 'Reminders' && <><h2>Reminders</h2>
      <div className="setting"><div className="info"><b>Pop-up reminders</b><span>Reminders for events and tasks, and your nudges, drop in at the top of the screen, even when Memoraine is closed to the tray and another app is in front. Turn off to stop them all.</span></div>
        <input type="checkbox" className="switch" checked={popups} onChange={async e => setPopups((await db.settings.set({ popups: e.target.checked })).popups)} /></div>
      <div className="setting"><div className="info"><b>Pop-up before a task is due</b><span>For tasks that have a time, like Google Calendar.</span></div>
        <Select value={taskLead} className="w150" onChange={async v => setTaskLead((await db.settings.set({ taskLead: v })).taskLead)}
          options={[0, 5, 10, 15, 30].map(m => ({ value: m, label: m ? m + ' min before' : 'At the time' }))} /></div>
      <div className="setting"><div className="info"><b>Reminder time for tasks without a time</b><span>A task that only has a date reminds you at this time that day.</span></div>
        <Select value={dayTime} className="w150" onChange={async v => setDayTime((await db.settings.set({ taskDayTime: v })).taskDayTime)}
          options={['06:00', '07:00', '08:00', '09:00', '10:00', '12:00'].map(t => ({ value: t, label: t }))} /></div>
      <div className="setting"><div className="info"><b>Morning brief</b><span>A pop-up once a day with how many events and tasks you have today and what is overdue.</span></div>
        <input type="checkbox" className="switch" aria-label="Morning brief" checked={brief} onChange={async e => setBrief((await db.settings.set({ dailyBrief: e.target.checked })).dailyBrief)} /></div>
      <div className="setting"><div className="info"><b>Morning brief time</b><span>It shows from this time on, the first time Memoraine is running that day.</span></div>
        <Select value={briefTime} className="w150" disabled={!brief} onChange={async v => setBriefTime((await db.settings.set({ briefTime: v })).briefTime)}
          options={['06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'].map(t => ({ value: t, label: t }))} /></div>
      </>}
      {sec === 'Google Calendar' && <><h2>Google Calendar</h2>
      {ics?.connected ? (<>
        <div className="setting"><div className="info"><b>Connected</b>
          <span>{ics.error ? <span className="err">{ics.error}</span> : `${ics.count} events shown, read-only. Last updated ${ics.last ? new Date(ics.last).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'just now'}; refreshes every 15 minutes.`}</span></div>
          <span style={{ display: 'flex', gap: 6 }}>
            <button className="btn" disabled={busy} onClick={() => run(db.ics.sync())}>{busy ? 'Updating…' : 'Update now'}</button>
            <button className="btn danger" disabled={busy} onClick={() => run(db.ics.remove())}>Disconnect</button></span></div>
        <div className="setting"><div className="info"><b>Pop-up before Google events</b><span>How early the reminder appears. All-day events remind you at 9:00.</span></div>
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
      </>}
      {sec === 'Claude Code' && <><h2>Claude Code</h2>
      <div className="setting"><div className="info"><b>Let Claude Code use your notes</b>
        <span>Run this once in a terminal. Claude can then search, read and edit your notes, tasks and events. Pages it removes go to the Trash (restorable for 30 days); it never empties the Trash.</span></div></div>
      <div className="mcpcmd"><code>{mcpCmd}</code>
        <button className="btn" onClick={() => navigator.clipboard.writeText(mcpCmd).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>{copied ? 'Copied' : 'Copy'}</button></div>
      </>}
      {sec === 'Backup' && <><h2>Backup</h2>
      {folder && <div className="setting"><div className="info"><b>Where your data is kept</b>
        <span>{folder.shared ? 'A folder you chose: ' : MOBILE ? 'Inside the app, on this phone' : 'The default folder for this computer: '}{(folder.shared || !MOBILE) && <code id="data-dir">{folder.dir}</code>}</span>
        <span>{MOBILE ? 'Pick a folder that is kept in sync with your computer to open the same notes on both. Android lists only the cloud apps that let other apps use a whole folder, so yours may be missing or may refuse. In that case pick a folder on this phone and let a separate folder-sync app keep it in step with your cloud storage.'
          : 'Pick a folder that Google Drive, OneDrive or Dropbox keeps in sync to open the same notes on your computer and phone.'} Use Memoraine on one device at a time, and let the sync finish before opening it on the other.</span>
        {folder.fallback && <span className="err" id="data-fallback">The folder you chose{folder.chosen ? ` (${folder.chosen})` : ''} is not in use right now, so {MOBILE ? 'this phone\'s own copy' : 'this computer\'s own folder'} is. What you change is kept, and you are asked about it when the folder is back.</span>}
        {folder.pending && !folder.fallback && <span className="err">Some changes have not reached the folder yet. They are kept on this phone and are sent as soon as the folder answers.</span>}</div>
        <span className="row-actions"><button className="btn" id="data-change" onClick={() => changeFolder(db.dataFolder.choose())}>Change folder…</button>
        {(folder.shared || folder.fallback) && <button className="btn ghost" id="data-default" onClick={() => changeFolder(db.dataFolder.useDefault())}>Use the default</button>}</span></div>}
      <div className="setting"><div className="info"><b>Export all pages</b><span>{MOBILE ? 'Saves every page as Markdown files in one .zip you can send to your computer (unzip it there and use Import). ' : 'Saves every page as a Markdown file in a folder you pick (sections and subpages become folders). Opens in any editor.'}</span></div>
        <button className="btn" id="export-all" onClick={() => db.backup.export()}>Export…</button></div>
      <div className="setting"><div className="info"><b>Import pages</b><span>Add pages from a folder of Markdown or HTML files, including a Notion export. Nothing is overwritten.</span></div>
        <button className="btn" id="import-all" onClick={() => db.backup.import()}>Import…</button></div>
      </>}
      {sec === 'System' && <><h2>System</h2>
      <div className="setting"><div className="info"><b>Start with Windows</b><span>Runs quietly in the tray so reminders always fire.</span></div>
        <input type="checkbox" className="switch" checked={auto} onChange={async e => setAuto(await db.setAutostart(e.target.checked))} /></div>
      </>}
      {sec === 'Shortcuts' && <><h2>Shortcuts</h2>
      <ShortcutList />
      </>}
      </div></div>
    </div>
  );
}
