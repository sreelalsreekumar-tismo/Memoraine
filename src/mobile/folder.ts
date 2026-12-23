// The phone's copy of the data, and the folder it can share with a computer.
// The phone always works on its own copy (in the app's storage) and writes the whole file to the folder after each change. Before it writes, it checks that
// the file there is still the one its copy was made from. If another device changed it, the user chooses, and the version that is not used is kept as a file.
import { registerPlugin } from '@capacitor/core';

type Saf = {
  pickFolder(): Promise<{ tree: string; name: string }>;
  readFile(o: { tree: string; name: string }): Promise<{ exists: boolean; data?: string; modified?: number }>;
  /** swap: write a complete new file first and then put it in the place of the old one, so an interrupted save cannot leave half a file. */
  writeFile(o: { tree: string; name: string; data: string; swap?: boolean }): Promise<{ modified: number }>;
  stat(o: { tree: string; name: string }): Promise<{ exists: boolean; modified?: number }>;
  deleteFile(o: { tree: string; name: string }): Promise<void>;
};
const saf = (): Saf => (window as any).__safFolder ?? registerPlugin<Saf>('SafFolder'); // android/.../SafFolderPlugin.java
const DB_FILE = 'memoraine.db', LOCK_FILE = 'memoraine.lock', LOCK_FRESH = 90_000;
const ls = { get: (k: string) => localStorage.getItem('mem.' + k) || '', set: (k: string, v: string) => (v ? localStorage.setItem('mem.' + k, v) : localStorage.removeItem('mem.' + k)) };
const me = (() => { let d = ls.get('device'); if (!d) { d = 'phone-' + Math.random().toString(36).slice(2, 8); ls.set('device', d); } return d; })();
const fromB64 = (s: string) => Uint8Array.from(atob(s), c => c.charCodeAt(0));
export const b64 = (bytes: Uint8Array) => { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000)); return btoa(s); };
const digest = async (bytes: Uint8Array) => b64(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes as BufferSource)));
const message = (e: unknown) => String((e as any)?.message || e);

// 'db' = the copy the app works on; 'own' = the phone's own notes, set aside while it uses the notes of a folder
const IDB = 'memoraine', STORE = 'kv';
const idb = () => new Promise<IDBDatabase>((res, rej) => { const r = indexedDB.open(IDB, 1); r.onupgradeneeded = () => r.result.createObjectStore(STORE); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
const idbGet = async (key: string): Promise<Uint8Array | null> => { const d = await idb(); return new Promise((res, rej) => { const q = d.transaction(STORE).objectStore(STORE).get(key); q.onsuccess = () => res(q.result ?? null); q.onerror = () => rej(q.error); }); };
const idbPut = async (key: string, bytes: Uint8Array) => { const d = await idb(); return new Promise<void>((res, rej) => { const t = d.transaction(STORE, 'readwrite'); t.objectStore(STORE).put(bytes, key); t.oncomplete = () => res(); t.onerror = () => rej(t.error); }); };

// What the phone remembers (localStorage): folder / folderName = the chosen folder; stamp / sum = time and checksum of the folder's file that this phone's copy
// was made from; unsent = '1' while the copy has changes the folder does not; ownDate = when 'own' was set aside.
type Theirs = { exists: boolean; bytes: Uint8Array; sum: string; modified: number };
const read = async (tree: string): Promise<Theirs> => {
  const f = await saf().readFile({ tree, name: DB_FILE }), bytes = fromB64(f.data || '');
  return { exists: f.exists, bytes, sum: f.exists ? await digest(bytes) : '', modified: f.modified ?? 0 };
};
const base = (f: { sum: string; modified: number }) => { ls.set('stamp', String(f.modified || '')); ls.set('sum', f.sum); };
const write = async (tree: string, bytes: Uint8Array) => { const r = await saf().writeFile({ tree, name: DB_FILE, data: b64(bytes), swap: true }); return { sum: await digest(bytes), modified: r.modified ?? 0 }; };
/** The folder's file if it is not the one our copy was made from, else null. The time is only a hint (a cloud app may set its own after an upload): the content decides. */
async function foreign(tree: string): Promise<Theirs | null> {
  const st = await saf().stat({ tree, name: DB_FILE });
  if (!st.exists) throw new Error('memoraine.db is not in the folder at the moment');
  if (st.modified && String(st.modified) === ls.get('stamp')) return null;
  const f = await read(tree); if (!f.exists) throw new Error('memoraine.db is not in the folder at the moment');
  if (f.sum === ls.get('sum')) { base(f); return null; }
  return f;
}
const dated = (what: string) => `memoraine-${what}-${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}.db`;
const keepInFolder = (tree: string, what: string, bytes: Uint8Array) => saf().writeFile({ tree, name: dated(what), data: b64(bytes) });

type Lock = { device: string; at: number };
/** Another device that has the folder's data open right now. A lock that cannot be read (half written or half synced) counts as none. */
async function otherOwner(tree: string): Promise<Lock | null> {
  try { const l = await saf().readFile({ tree, name: LOCK_FILE }), lock = JSON.parse(atob(l.data || '')); return lock?.device && lock.device !== me && Date.now() - lock.at < LOCK_FRESH ? lock : null; } catch { return null; }
}
const takeLock = (tree: string) => saf().writeFile({ tree, name: LOCK_FILE, data: b64(new TextEncoder().encode(JSON.stringify({ device: me, at: Date.now() }))) }).then(() => {}, () => {});
const dropLock = async (tree: string) => { try { const l = await saf().readFile({ tree, name: LOCK_FILE }); if (l.exists && JSON.parse(atob(l.data || '')).device === me) await saf().deleteFile({ tree, name: LOCK_FILE }); } catch { /* not ours, or the folder is not reachable */ } };
const openElsewhere = (l: Lock) => 'Memoraine looks open on another device (' + l.device + '). Using the same data on two devices at the same time can lose changes.';

/** `load` turns the bytes of a database file into an open, up-to-date database, or null when the file is damaged. */
export async function openPhoneData<D extends { export(): Uint8Array; close(): void }>(load: (bytes: Uint8Array | null) => D | null) {
  const opens = (bytes: Uint8Array) => { const d = bytes.length ? load(bytes) : null; d?.close(); return !!d; };
  let folder = ls.get('folder');
  let shared = !!folder; // the folder is chosen and in use; false with a folder chosen = working on the phone's copy for now
  let warned = false, seen = ''; // seen: the folder's file as it was at the start, whatever it was, so an unusable one is not looked at over and over
  let sdb: D | null = null;
  const local = await idbGet('db');

  /** Both sides changed. Returns true when the folder's version is to be used; the version that loses is kept as a file in the folder. */
  const choose = async (mine: Uint8Array, theirs: Theirs) => {
    const useTheirs = confirm('The notes in "' + ls.get('folderName') + '" were changed on another device, and this phone also has changes that are not in the folder yet.\n\nOK = use the notes from the folder.\nCancel = use this phone\'s notes.\n\nThe other version is kept in the folder as a separate file.');
    if (useTheirs) await keepInFolder(folder, 'from-' + me, mine); else await keepInFolder(folder, 'before-replace', theirs.bytes);
    return useTheirs;
  };

  if (shared) {
    try {
      const theirs = await read(folder); seen = theirs.sum;
      const db = theirs.exists ? load(theirs.bytes.length ? theirs.bytes : new Uint8Array(1)) : null;
      const lock = await otherOwner(folder);
      if (lock) { if (confirm(openElsewhere(lock) + '\n\nOK = open it here anyway. Cancel = keep this phone out of the shared folder for now.')) await takeLock(folder); else shared = false; }
      if (!theirs.exists) { shared = false; alert('The data file is not in the folder at the moment (the sync may not have finished), so this phone is using its own copy for now.'); }
      else if (!db) { // cut off by an interrupted save or sync
        if (shared && local && confirm('The data file in "' + ls.get('folderName') + '" is damaged or only partly there. A save or a sync was probably interrupted.\n\nOK = put this phone\'s copy in its place (the damaged file is kept).\nCancel = leave it alone and use this phone\'s copy for now.')) {
          if (theirs.bytes.length) await keepInFolder(folder, 'damaged', theirs.bytes);
          base(await write(folder, local)); ls.set('unsent', '');
        } else { shared = false; if (!local) alert('The data file in the folder is damaged or only partly there, so this phone is starting with empty notes for now. Nothing in the folder was changed.'); }
      } else {
        const unsent = !!ls.get('unsent') && !!local && (await digest(local)) !== theirs.sum;
        if (!unsent) { sdb = db; base(theirs); ls.set('unsent', ''); await idbPut('db', theirs.bytes); }
        else if (theirs.sum !== ls.get('sum') && shared && await choose(local!, theirs)) { sdb = db; base(theirs); ls.set('unsent', ''); await idbPut('db', theirs.bytes); }
        else if (theirs.sum !== ls.get('sum') && shared) base(theirs); // the phone's version was chosen: it goes into the folder below
      }
    } catch (e) { console.error('data folder', e); shared = false; alert('The data folder could not be reached, so this phone is using its own copy for now. What you change is kept and goes to the folder later.'); }
  }
  let fresh = false;
  if (!sdb) {
    sdb = load(local); fresh = !local;
    if (!sdb) { await idbPut('damaged', local!); alert('The notes on this phone could not be opened. A copy of the damaged data is kept in the app, and it starts with empty notes.'); sdb = load(null)!; fresh = true; }
  }
  const db = sdb;

  let timer: any = null, saving: Promise<void> = Promise.resolve(), stopped = false, beat: any = null, edits = 0;
  /** Save to the phone, then to the folder. What does not reach the folder stays marked as unsent and is tried again. */
  const save = async () => {
    if (stopped) return;
    const bytes = db.export(), at = edits; await idbPut('db', bytes);
    if (!shared || !ls.get('unsent')) return;
    try {
      const theirs = await foreign(folder);
      if (theirs) {
        if (document.visibilityState === 'hidden') return; // nobody is there to answer: asked when the app is in front again
        if (!opens(theirs.bytes)) throw new Error('memoraine.db in the folder is only partly there; a sync may still be going on'); // never write over it blindly: at the next start the user can repair it
        if (await choose(bytes, theirs)) { stopped = true; clearTimeout(timer); await idbPut('db', theirs.bytes); base(theirs); ls.set('unsent', ''); location.reload(); return; }
        base(theirs);
      }
      base(await write(folder, bytes)); warned = false;
      if (edits === at) ls.set('unsent', ''); // only now, and only if nothing changed during the write: the app can be stopped at any moment
    } catch (e) {
      console.error('saving to the folder failed', e);
      if (!warned && document.visibilityState !== 'hidden') { warned = true; alert('Your changes could not be saved to "' + ls.get('folderName') + '". They are kept on this phone and are sent when the folder answers again.'); }
    }
  };
  const flush = () => { clearTimeout(timer); timer = null; saving = saving.then(save).catch(e => console.error('saving failed', e)); return saving; };
  const dirty = () => { if (stopped) return; edits++; if (folder) ls.set('unsent', '1'); if (!timer) timer = setTimeout(flush, 400); };
  /** Leave for another copy of the data: nothing may be written over it on the way out. */
  const leaveWith = async (bytes: Uint8Array) => { stopped = true; clearTimeout(timer); timer = null; await saving; await idbPut('db', bytes); };

  /** Shared folder: say this phone has the data open while it is in front. If another device took over in the meantime, its lock is left alone. */
  const holdLock = async () => {
    if (!shared) return;
    const other = await otherOwner(folder);
    if (other && !confirm(openElsewhere(other) + '\n\nOK = go on here anyway. Cancel = keep this phone out of the shared folder for now.')) { shared = false; clearInterval(beat); return; }
    if (shared) await takeLock(folder);
  };
  const front = async (returning: boolean) => {
    if (!folder || stopped) return;
    try {
      if (!shared) { // see if the folder can be used again; not right after the start, which has just looked
        if (returning && !(await otherOwner(folder))) { const f = await read(folder); if (f.exists && f.bytes.length && (f.sum !== seen || opens(f.bytes))) { await flush(); stopped = true; location.reload(); } }
        return;
      }
      clearInterval(beat); beat = setInterval(async () => { await holdLock(); if (shared && ls.get('unsent') && !timer) flush(); }, 30000);
      if (returning) await holdLock(); else await takeLock(folder);
      if (!shared) return;
      if (ls.get('unsent')) await flush();
      else {
        const theirs = await foreign(folder);
        if (theirs && theirs.sum !== seen && opens(theirs.bytes) && !ls.get('unsent')) { await leaveWith(theirs.bytes); base(theirs); location.reload(); }
      }
    } catch (e) { console.error('data folder', e); /* not reachable now */ }
  };
  addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') { clearInterval(beat); (timer ? flush() : saving).then(() => { if (shared) return dropLock(folder); }); } else front(true);
  });
  addEventListener('pagehide', () => { if (timer) flush(); });
  if (fresh) await flush();
  front(false);

  const info = () => ({ dir: ls.get('folderName'), defaultDir: '', shared: !!folder, fallback: !!folder && !shared, pending: !!folder && !!ls.get('unsent') && warned, file: '' });
  return {
    db, dirty, flush,
    dataFolder: {
      info: async () => info(),
      choose: async () => {
        let pick; try { pick = await saf().pickFolder(); } catch (e) { if (!/cancel/i.test(message(e))) alert('That folder cannot be used.\n\n' + message(e)); return null; }
        try {
          await flush();
          if (pick.tree === folder && shared) return info();
          const theirs = await read(pick.tree), usable = theirs.exists && opens(theirs.bytes);
          if (pick.tree === folder && usable) { stopped = true; location.reload(); return info(); } // the start-up brings the two together
          const other = await otherOwner(pick.tree);
          if (other && !confirm(openElsewhere(other) + '\n\nOK = go on anyway. Cancel = leave the folder alone.')) return null;
          if (usable && confirm('"' + pick.name + '" already has Memoraine data.\n\nOK = use the data in that folder (this phone\'s own notes are set aside; "Use the default" brings them back).\nCancel = more choices.')) {
            if (folder && ls.get('unsent')) { alert('Some changes have not reached "' + ls.get('folderName') + '" yet. Open Memoraine again when that folder is available, or choose "Use the default" first.'); return null; }
            if (!folder) { await idbPut('own', db.export()); ls.set('ownDate', new Date().toISOString()); }
            await leaveWith(theirs.bytes);
            if (folder) await dropLock(folder);
            ls.set('folder', pick.tree); ls.set('folderName', pick.name); ls.set('unsent', ''); base(theirs);
            if (other) await takeLock(pick.tree);
            location.reload(); return null;
          }
          if (theirs.exists) {
            if (!confirm((usable ? '' : 'The data file in "' + pick.name + '" is empty or damaged.\n\n') + 'Replace the data in "' + pick.name + '" with this phone\'s data? A copy of what is there is kept in the same folder.')) return null;
            if (theirs.bytes.length) await keepInFolder(pick.tree, 'before-replace', theirs.bytes);
          } else if (!confirm('Move your data to "' + pick.name + '"? It is used from there from now on.')) return null;
          const at = edits, written = await write(pick.tree, db.export()); // only when this worked does the folder become the chosen one
          if (folder) await dropLock(folder);
          folder = pick.tree; shared = true; warned = false; ls.set('folder', folder); ls.set('folderName', pick.name); base(written);
          ls.set('unsent', edits === at ? '' : '1');
          await takeLock(folder); await front(false);
          return info();
        } catch (e) { alert('The folder was not changed: "' + pick.name + '" could not be used.\n\n' + message(e)); return info(); }
      },
      useDefault: async () => {
        if (!confirm('Keep the data only on this phone again? The folder keeps its copy, and this phone stops updating it.')) return null;
        await flush();
        const own = ls.get('ownDate') ? await idbGet('own') : null, date = own ? new Date(ls.get('ownDate')).toLocaleDateString() : '';
        const back = !!own && opens(own) && confirm('Which notes do you want on this phone?\n\nOK = the notes that were set aside on this phone on ' + date + '.\nCancel = the notes you see now, from the folder.');
        if (shared) await dropLock(folder);
        shared = false; clearInterval(beat); folder = ''; for (const k of ['folder', 'folderName', 'stamp', 'sum', 'unsent']) ls.set(k, '');
        if (back) { // swap the two, so the notes from the folder are not lost either
          await idbPut('own', db.export()); ls.set('ownDate', new Date().toISOString());
          await leaveWith(own!); location.reload(); return null;
        }
        return info();
      },
    },
  };
}
