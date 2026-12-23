// The phone app has no Electron behind it. This builds the same `window.native` the interface expects, on a SQLite database
// (sql.js) that lives inside the app and is saved to the phone's storage, so every screen works unchanged and fully offline.
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { migrate } from '../../electron/schema.cjs';
import { exportEntries, importEntries } from '../../electron/backup-core.cjs';
import { zipStore, unzip } from './zip';
import { planReminders } from './plan';
import { registerPlugin } from '@capacitor/core';

// A folder chosen in Settings (for example a Google Drive or OneDrive folder) can hold the database file, so the same notes open on the computer.
// The file is the computer app's own memoraine.db; Android's folder picker is reached through the SafFolder plugin (android/.../SafFolderPlugin.java).
type Saf = {
  pickFolder(): Promise<{ tree: string; name: string }>;
  readFile(o: { tree: string; name: string }): Promise<{ exists: boolean; data?: string; modified?: number }>;
  writeFile(o: { tree: string; name: string; data: string }): Promise<{ modified: number }>;
  stat(o: { tree: string; name: string }): Promise<{ exists: boolean; modified?: number }>;
  deleteFile(o: { tree: string; name: string }): Promise<void>;
};
const saf = (): Saf => (window as any).__safFolder ?? registerPlugin<Saf>('SafFolder');
const DB_FILE = 'memoraine.db', LOCK_FILE = 'memoraine.lock', BACKUP_FILE = 'memoraine-before-replace.db', LOCK_FRESH = 90_000;
const ls = { get: (k: string) => localStorage.getItem('mem.' + k) || '', set: (k: string, v: string) => (v ? localStorage.setItem('mem.' + k, v) : localStorage.removeItem('mem.' + k)) };
const me = (() => { let d = ls.get('device'); if (!d) { d = 'phone-' + Math.random().toString(36).slice(2, 8); ls.set('device', d); } return d; })();
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));

const IDB = 'memoraine', STORE = 'kv', KEY = 'db';
const idb = () => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async (): Promise<Uint8Array | null> => { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(KEY); q.onsuccess = () => res(q.result ?? null); q.onerror = () => rej(q.error); }); };
const idbPut = async (bytes: Uint8Array) => { const d = await idb(); return new Promise<void>((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(bytes, KEY); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); };

/** sql.js behind the small subset of the node:sqlite API that the shared code (schema, backup) uses. */
export function adapt(sdb: any) {
  const clean = (p: any[]) => p.map(v => (v === undefined ? null : v));
  const all = (sql: string, p: any[]) => { const st = sdb.prepare(sql); try { st.bind(clean(p)); const out: any[] = []; while (st.step()) out.push(st.getAsObject()); return out; } finally { st.free(); } };
  return {
    exec: (sql: string) => { sdb.run(sql); },
    prepare: (sql: string) => ({
      all: (...p: any[]) => all(sql, p),
      get: (...p: any[]) => all(sql, p)[0],
      run: (...p: any[]) => { sdb.run(sql, clean(p)); return { changes: sdb.getRowsModified(), lastInsertRowid: sdb.exec('SELECT last_insert_rowid()')[0].values[0][0] }; },
    }),
  };
}

const DEFAULTS = { popups: true, taskLead: 10, taskDayTime: '09:00', dailyBrief: true, briefTime: '08:30' };
const settings = {
  get: () => ({ ...DEFAULTS, ...JSON.parse(localStorage.getItem('mem.settings') || '{}') }),
  set(patch: Record<string, unknown>) { const s = { ...this.get(), ...patch }; localStorage.setItem('mem.settings', JSON.stringify(s)); return s; },
};
const cap = () => (window as any).Capacitor;
const isApp = () => !!cap()?.isNativePlatform?.();
const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };

/** Hand a file over: the phone's share sheet inside the app, a download in a browser. */
async function shareFile(name: string, bytes: Uint8Array, mime: string) {
  if (isApp()) {
    const { Filesystem, Directory } = await import('@capacitor/filesystem'), { Share } = await import('@capacitor/share');
    const w = await Filesystem.writeFile({ path: name, data: b64(bytes), directory: Directory.Cache });
    await Share.share({ title: name, url: w.uri, dialogTitle: 'Save or send' });
  } else {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
}
const pickFiles = (accept: string) => new Promise<File[]>(res => {
  const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.accept = accept;
  i.onchange = () => res([...(i.files || [])]); i.oncancel = () => res([]); i.click();
});

export async function installMobile() {
  const SQL = await initSqlJs({ locateFile: () => wasmUrl });
  let saved = await idbGet();
  // a chosen data folder: its file is the source of truth (another device may have changed it since this phone last looked)
  let shared = !!ls.get('folder');
  if (shared) {
    try {
      const tree = ls.get('folder'), f = await saf().readFile({ tree, name: DB_FILE });
      if (f.exists && f.data) { saved = fromB64(f.data); ls.set('stamp', String(f.modified ?? 0)); }
      const l = await saf().readFile({ tree, name: LOCK_FILE });
      if (l.exists && l.data) { const lock = JSON.parse(atob(l.data)); if (lock.device && lock.device !== me && Date.now() - lock.at < LOCK_FRESH && !confirm('Memoraine looks open on another device (' + lock.device + '). Using the same data on two devices at the same time can lose changes.\n\nOK = open it here anyway. Cancel = keep this phone out of the shared folder for now.')) shared = false; }
    } catch (e) { console.error('data folder', e); shared = false; alert('The data folder could not be reached, so this phone is using its own copy for now.'); }
  }
  const sdb = new SQL.Database(saved ?? undefined), db = adapt(sdb);
  migrate(db);
  let timer: any = null, flushing: Promise<void> = Promise.resolve();
  const putFolder = async (bytes: Uint8Array) => { const r = await saf().writeFile({ tree: ls.get('folder'), name: DB_FILE, data: b64(bytes) }); ls.set('stamp', String(r.modified ?? 0)); };
  const flush = () => { clearTimeout(timer); timer = null; flushing = flushing.then(async () => { const bytes = sdb.export(); await idbPut(bytes); if (shared) await putFolder(bytes); }).catch(e => console.error('saving failed', e)); return flushing; };
  const dirty = () => { if (!timer) timer = setTimeout(flush, 400); };
  // shared folder: say this phone has the data open while it is in front, let go when it is not, and pick up what another device changed meanwhile
  const lock = (on: boolean) => { if (!shared) return; const o = { tree: ls.get('folder'), name: LOCK_FILE }; (on ? saf().writeFile({ ...o, data: b64(new TextEncoder().encode(JSON.stringify({ device: me, at: Date.now() }))) }) : saf().deleteFile(o)).catch(() => {}); };
  let beat: any = null;
  const front = async () => {
    if (!shared) return;
    lock(true); clearInterval(beat); beat = setInterval(() => lock(true), 30000);
    try { const st = await saf().stat({ tree: ls.get('folder'), name: DB_FILE }); if (st.exists && (st.modified ?? 0) > Number(ls.get('stamp') || 0)) location.reload(); } catch { /* folder not reachable now */ }
  };
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearInterval(beat); (timer ? flush() : flushing).then(() => lock(false)); } else front(); });
  front();
  addEventListener('pagehide', () => { if (timer) flush(); });
  if (!saved) await flush();
  document.documentElement.classList.add('mobile'); (window as any).__mobile = true;

  // reminders: plan the next two weeks and hand them to Android's alarm clock (they ring with the app closed)
  let planTimer: any = null;
  const reschedule = async () => {
    if (!isApp()) return;
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions(); if (perm.display !== 'granted' && (await LocalNotifications.requestPermissions()).display !== 'granted') return;
      const s = settings.get(); if (!s.popups) { const p = await LocalNotifications.getPending(); if (p.notifications.length) await LocalNotifications.cancel(p); return; }
      const { occurs } = await import('../api');
      const plan = planReminders({ tasks: db.prepare('SELECT id,title,due,status FROM tasks').all(), events: db.prepare('SELECT id,title,start,end,all_day,reminder,repeat FROM events').all(), now: Date.now(), taskLead: s.taskLead, dayTime: s.taskDayTime, occurs: occurs as any });
      const pending = await LocalNotifications.getPending(); if (pending.notifications.length) await LocalNotifications.cancel(pending);
      if (plan.length) await LocalNotifications.schedule({ notifications: plan.map(p => ({ id: p.id, title: p.title, body: p.body, schedule: { at: new Date(p.at), allowWhileIdle: true } })) });
    } catch (e) { console.error('reminders', e); }
  };
  const planSoon = () => { clearTimeout(planTimer); planTimer = setTimeout(reschedule, 1500); };
  planSoon(); addEventListener('focus', planSoon);

  const noIcs = { connected: false, last: '', count: 0, error: '', reminder: 10 };
  (window as any).native = {
    all: async (sql: string, p: any[] = []) => db.prepare(sql).all(...p),
    run: async (sql: string, p: any[] = []) => {
      const r = db.prepare(sql).run(...p); dirty();
      if (/\b(tasks|events)\b/i.test(sql)) planSoon();
      return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
    },
    save: async (name: string, data: string) => { await shareFile(name, new TextEncoder().encode(data), 'text/markdown'); return true; },
    onNavigate: () => {}, onDataChanged: () => () => {},
    settings: { get: async () => settings.get(), set: async (patch: any) => { const s = settings.set(patch); planSoon(); return s; } },
    ics: { status: async () => noIcs, set: async () => noIcs, sync: async () => noIcs, remove: async () => noIcs, setReminder: async () => noIcs },
    backup: {
      // everything as one .zip of Markdown files: unzip it on the computer and use Import there (or import the same file here)
      export: async () => { const entries = exportEntries(db); await shareFile('Memoraine export.zip', zipStore(entries), 'application/zip'); return { count: entries.length, dir: 'Memoraine export.zip' }; },
      import: async () => {
        const files = await pickFiles('.zip,.md,.markdown,.txt,.html,.htm,application/zip,text/*'); if (!files.length) return null;
        const entries = [];
        for (const f of files) {
          if (/\.zip$/i.test(f.name)) entries.push(...await unzip(new Uint8Array(await f.arrayBuffer())));
          else entries.push({ rel: f.name, text: await f.text() });
        }
        const n = importEntries(db, entries); dirty(); window.dispatchEvent(new Event('memoraine:data')); window.dispatchEvent(new Event('focus'));
        return { count: n, dir: '' };
      },
    },
    setTheme: async () => {}, getAutostart: async () => false, setAutostart: async () => false,
    mcpInfo: async () => ({ script: '', exe: '', packaged: false }),
    toast: async () => {},
    dataFolder: {
      info: async () => ({ dir: ls.get('folderName'), defaultDir: '', shared: !!ls.get('folder'), fallback: !!ls.get('folder') && !shared, file: '' }),
      choose: async () => {
        let pick; try { pick = await saf().pickFolder(); } catch { return null; } // cancelled
        const exists = (await saf().stat({ tree: pick.tree, name: DB_FILE })).exists;
        const bytes = sdb.export();
        if (exists) {
          if (confirm('"' + pick.name + '" already has Memoraine data.\n\nOK = use the data in that folder (this phone\'s own notes stay on the phone).\nCancel = more choices.')) { ls.set('folder', pick.tree); ls.set('folderName', pick.name); ls.set('stamp', ''); location.reload(); return null; }
          if (!confirm('Replace the data in "' + pick.name + '" with this phone\'s data? A copy of what is there is kept in the same folder.')) return null;
          const old = await saf().readFile({ tree: pick.tree, name: DB_FILE }); if (old.data) await saf().writeFile({ tree: pick.tree, name: BACKUP_FILE, data: old.data });
        } else if (!confirm('Move your data to "' + pick.name + '"? It is used from there from now on.')) return null;
        ls.set('folder', pick.tree); ls.set('folderName', pick.name); shared = true; await putFolder(bytes); front();
        return { dir: pick.name, defaultDir: '', shared: true, fallback: false, file: '' };
      },
      useDefault: async () => {
        if (!confirm('Keep the data only on this phone again? The folder keeps its copy, and this phone stops updating it.')) return null;
        shared = false; lock(false); ls.set('folder', ''); ls.set('folderName', ''); ls.set('stamp', ''); await idbPut(sdb.export());
        return { dir: '', defaultDir: '', shared: false, fallback: false, file: '' };
      },
    },
    flush,
  };
}
