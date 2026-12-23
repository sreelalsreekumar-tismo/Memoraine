// The phone app has no Electron behind it. This builds the same `window.native` the interface expects, on a SQLite database
// (sql.js) that lives inside the app and is saved to the phone's storage, so every screen works unchanged and fully offline.
import initSqlJs from 'sql.js/dist/sql-wasm.js';
import wasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { migrate } from '../../electron/schema.cjs';
import { exportEntries, importEntries } from '../../electron/backup-core.cjs';
import { zipStore, unzip } from './zip';
import { planReminders } from './plan';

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
  const saved = await idbGet();
  const sdb = new SQL.Database(saved ?? undefined), db = adapt(sdb);
  migrate(db);
  let timer: any = null, flushing: Promise<void> = Promise.resolve();
  const flush = () => { clearTimeout(timer); timer = null; flushing = flushing.then(() => idbPut(sdb.export())).catch(e => console.error('saving failed', e)); return flushing; };
  const dirty = () => { if (!timer) timer = setTimeout(flush, 400); };
  addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && timer) flush(); });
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
    flush,
  };
}
