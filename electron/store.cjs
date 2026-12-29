// The open database, wherever it is kept.
// In this computer's own folder it stays open. In a shared folder it is opened for each piece of work and closed again, so a sync tool can
// replace the file at any time, and what is read is always what is in the file now, never something remembered from an older version of it.
const fs = require('fs'), path = require('path');
const { DatabaseSync } = require('node:sqlite');
const df = require('./datafolder.cjs');
const { migrate } = require('./schema.cjs');
const { importChanges } = require('./away.cjs');

const WHY = {
  folder: 'The folder is not available. The drive may be unplugged, or the sync program may not be running yet.',
  missing: 'The folder is there, but it has no Memoraine data file yet. The sync may not have finished, or the file was moved.',
  empty: 'The data file in the folder is empty. A save or a sync was probably interrupted, or is still going on.',
  damaged: 'The data file in the folder is damaged or only partly there. A save or a sync was probably interrupted, or is still going on.',
  busy: 'Another program is using the data file.',
  unreadable: 'The data file in the folder could not be read.',
};

function create({ userData, device = df.device() }) {
  const backups = path.join(userData, 'backups'), baseFile = path.join(userData, 'away-base.db');
  let where = null, db = null, sig = '', changed = false, problem = '', outside = 0;
  const fail = why => Object.assign(new Error(WHY[why]), { why });

  /** What stops the shared data at `w` from being used, or ''. */
  const problemWith = w => (!fs.existsSync(w.dir) ? 'folder' : df.inspect(w.file));
  /** Check a shared file and bring it up to date. Runs when it is opened and again each time someone else has changed it. */
  function prepare(w, first) {
    const why = problemWith(w); if (why) throw fail(why);
    const d = df.openExisting(w.file);
    try {
      if (first) df.dailyBackup(w.file, backups);
      try { df.setJournal(d, true); } catch { /* another program has it open: keep the mode it has */ }
      migrate(d);
    } finally { d.close(); }
    return df.signature(w.file);
  }
  /** Start using the data at `w`. If that fails, whatever was in use before stays in use. */
  function open(w) {
    let next = null, nextSig = '';
    if (w.shared) nextSig = prepare(w, true);
    else {
      fs.mkdirSync(w.dir, { recursive: true });
      const existed = fs.existsSync(w.file);
      next = new DatabaseSync(w.file);
      try {
        next.exec('PRAGMA busy_timeout = 5000'); // the Claude helper may be writing at the same moment: wait instead of failing
        if (existed) { try { next.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* the helper is reading: the copy misses its last changes */ } df.dailyBackup(w.file, backups); }
        try { df.setJournal(next, false); } catch { /* another program has it open: keep the mode it has */ }
        migrate(next);
      } catch (e) { next.close(); throw e; }
    }
    release(); db = next; sig = nextSig; where = w; problem = ''; changed = false;
  }
  function release() {
    if (db) { try { db.close(); } catch { /* already closed */ } db = null; }
    if (where?.shared) df.clearLock(where.dir, device);
  }

  /** Run `fn` with the open database. `fn` must finish its work before it returns (no awaiting inside). */
  function use(fn) {
    if (!where) throw new Error('The data is not open yet');
    if (!where.shared) return fn(db);
    let now = df.signature(where.file);
    for (let i = 0; !now && i < 6; i++) { df.pause(50); now = df.signature(where.file); } // a sync tool that swaps the file leaves it missing for a moment
    if (!now) throw fail(fs.existsSync(where.dir) ? 'missing' : 'folder');
    if (now !== sig) { sig = prepare(where); changed = true; outside++; }
    const d = df.openExisting(where.file);
    try { return fn(d); } finally { d.close(); sig = df.signature(where.file); }
  }
  /** Look for changes made by another device. `changed`: read everything again. `problem`: why the shared data cannot be used right now, or ''. */
  function poll() {
    if (where?.shared) {
      const now = df.signature(where.file), had = problem;
      if (now && now === sig) problem = '';
      else try { sig = prepare(where); changed = true; outside++; problem = ''; } catch (e) { problem = e.message; }
      if (had && !problem) changed = true;
    }
    const r = { changed, problem }; changed = false; return r;
  }

  /** Move to another folder. mode 'copy': put the data in use now there first (what was there is kept as a backup); 'use': open what is there. */
  function switchTo(target, mode) {
    const home = df.samePath(target, userData);
    const to = { dir: home ? userData : target, file: path.join(home ? userData : target, df.DB_NAME), shared: !home, chosen: home ? '' : target, defaultDir: userData, available: true };
    const away = df.readLocation(userData).away;
    if (mode === 'copy') use(d => df.copyInto(d, to.dir, backups));
    else { const why = problemWith(to); if (why) throw fail(why); }
    const before = where; open(to);
    try {
      if (mode !== 'copy' && !home && away) df.writeLocation(userData, { dir: target, away }); // changes made while the folder was away are still to be offered
      else { df.saveChoice(userData, target); fs.rmSync(baseFile, { force: true }); }
    } catch (e) { open(before); throw e; }
  }

  // ---- the chosen folder is not available: this computer's own folder stands in for it ----
  /** When this computer's own copy was last changed, or null if there is none. */
  const ownCopyDate = () => { try { return new Date(Math.max(...['', '-wal'].map(x => { try { return fs.statSync(path.join(userData, df.DB_NAME) + x).mtimeMs; } catch { return 0; } })) || NaN); } catch { return null; } };
  function standIn() {
    const w = df.fallbackPlace(userData), loc = df.readLocation(userData);
    if (!loc.away) { // remember what the copy looks like now, so the changes made from here on can be told apart later
      fs.rmSync(baseFile, { force: true });
      if (fs.existsSync(w.file)) { const d = df.openExisting(w.file); try { d.prepare('VACUUM INTO ?').run(baseFile); } finally { d.close(); } }
      df.writeLocation(userData, { ...loc, away: { since: new Date().toISOString(), edited: false } });
    }
    open(w);
  }
  /** The user changed something while standing in. */
  function edited() { if (where?.fallback) markEdited(userData); }
  /** The changes made while standing in, once the shared folder is open again; null when there are none. */
  function awayChanges() {
    const { away } = df.readLocation(userData);
    if (!away || !where?.shared) return null;
    if (!away.edited) { endAway(false); return null; }
    return away;
  }
  function endAway(keep) {
    const file = path.join(userData, df.DB_NAME), loc = df.readLocation(userData);
    if (keep) df.keepCopy(file, backups, 'while-away');
    fs.rmSync(baseFile, { force: true }); delete loc.away; df.writeLocation(userData, loc);
  }
  /** Bring the changes into the shared data (add = true) or leave them out. Either way a copy of them stays in the backups folder. */
  function settleAway(add) {
    let count = null;
    if (add) {
      const own = df.openExisting(path.join(userData, df.DB_NAME));
      try {
        migrate(own);
        const base = fs.existsSync(baseFile) ? df.openExisting(baseFile) : null;
        try { if (base) migrate(base); count = use(d => importChanges(base, own, d, device)); } finally { base?.close(); }
      } finally { own.close(); }
    }
    outside++; endAway(true); return count;
  }
  /** Give up on the chosen folder and stay with the copy on this computer. */
  function stayHere() {
    df.saveChoice(userData, ''); fs.rmSync(baseFile, { force: true });
    where = { ...df.resolve(userData) };
  }

  return {
    get where() { return where; }, backups, problemWith, why: w => WHY[w] || '', open, use, poll, switchTo, standIn, ownCopyDate, edited, awayChanges, settleAway, stayHere,
    /** Nobody else is working with the data, so changes the app makes by itself cannot collide with theirs. */
    quiet: () => !!where && (!where.shared || !df.otherOwner(where.dir, device)),
    /** The device that is working with the shared data right now, or ''. */
    usedBy: () => (where?.shared && df.otherOwner(where.dir, device)?.device) || '',
    /** Goes up each time something other than this program changed the data. */
    outside: () => outside,
    close() { release(); where = null; },
  };
}
/** Note in location.json that the stand-in copy was changed (also called by the Claude helper). */
function markEdited(userData) {
  const loc = df.readLocation(userData);
  if (loc.away && !loc.away.edited) df.writeLocation(userData, { ...loc, away: { ...loc.away, edited: true } });
}
module.exports = { create, markEdited };
