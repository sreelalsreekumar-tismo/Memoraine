// Where the database lives. By default inside the app's own data folder; the user can pick another folder (for example one that
// Google Drive or OneDrive keeps in sync) so the same notes open on another computer or the phone. The choice is stored in
// location.json next to the app's settings, because it has to be known before the database can be opened.
const fs = require('fs'), path = require('path'), os = require('os');
const { pathToFileURL } = require('url');
const { DatabaseSync } = require('node:sqlite');

const DB_NAME = 'memoraine.db', LOCK_NAME = 'memoraine.lock', LOCK_FRESH_MS = 90 * 1000;
const SIDE_FILES = ['-journal', '-wal', '-shm']; // what SQLite may leave next to a database; one that belongs to another version of the file corrupts it
const locationFile = userData => path.join(userData, 'location.json');
/** { dir: the chosen folder, away: { since, edited } while this computer's own folder stands in for it } */
const readLocation = userData => { try { const l = JSON.parse(fs.readFileSync(locationFile(userData), 'utf8')); return l && typeof l === 'object' ? l : {}; } catch { return {}; } };
const writeLocation = (userData, loc) => fs.writeFileSync(locationFile(userData), JSON.stringify(loc));
const readChoice = userData => { const { dir } = readLocation(userData); return typeof dir === 'string' ? dir : ''; };
const samePath = (a, b) => path.relative(path.resolve(a), path.resolve(b)) === ''; // on Windows this ignores upper and lower case
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** The folder the data is in now: the chosen one, or the default (when the choice is gone, such as an unplugged drive, the default is NOT silently used: see `available`). */
function resolve(userData) {
  const chosen = readChoice(userData), dir = chosen || userData;
  return { dir, file: path.join(dir, DB_NAME), shared: !!chosen && !samePath(chosen, userData), chosen, defaultDir: userData, available: fs.existsSync(dir) };
}
/** This computer's own folder, standing in for a chosen folder that is not available. */
const fallbackPlace = userData => ({ dir: userData, file: path.join(userData, DB_NAME), shared: false, fallback: true, chosen: readChoice(userData), defaultDir: userData, available: true });
/** The folder in use right now, for a program other than the app (the Claude helper): while the app stands in with its own folder, so does the helper. */
const active = userData => (readLocation(userData).away ? fallbackPlace(userData) : resolve(userData));
function saveChoice(userData, dir) {
  if (!dir || samePath(dir, userData)) { fs.rmSync(locationFile(userData), { force: true }); return; }
  writeLocation(userData, { dir });
}
/** A shared folder is read by other devices and by sync tools, which do not cope with the extra -wal / -shm files: keep everything in the one file. */
function setJournal(db, shared) { db.exec(`PRAGMA journal_mode = ${shared ? 'DELETE' : 'WAL'}`); }
const hasData = dir => fs.existsSync(path.join(dir, DB_NAME));

/** Open a database that must already exist: SQLite would otherwise make an empty one when the file has just been moved or not been synced yet. */
function openExisting(file) {
  const db = file.startsWith('\\\\') ? (fs.statSync(file), new DatabaseSync(file)) : new DatabaseSync(new URL(pathToFileURL(file).href + '?mode=rw')); // SQLite does not take a network path (\\server\share) as an address
  try { db.exec('PRAGMA busy_timeout = 5000'); } catch (e) { db.close(); throw e; }
  return db;
}
const code = e => (e && typeof e.errcode === 'number' ? e.errcode & 0xff : 0);
const isBusy = e => code(e) === 5 || code(e) === 6;
/** What is wrong with a database file: '' (nothing), 'missing', 'empty', 'damaged' (cut off, or not a Memoraine database), 'busy' or 'unreadable'. */
function inspect(file) {
  let size; try { size = fs.statSync(file).size; } catch { return 'missing'; }
  if (!size) return 'empty';
  let db;
  try {
    db = openExisting(file);
    if (db.prepare('PRAGMA quick_check(1)').get()?.quick_check !== 'ok') return 'damaged';
    return db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='pages'").get() ? '' : 'damaged';
  } catch (e) { return isBusy(e) ? 'busy' : code(e) === 11 || code(e) === 26 ? 'damaged' : 'unreadable'; } finally { try { db?.close(); } catch { /* never opened */ } }
}

const IN_USE = 'Another program has the data in that folder open (for example the Claude helper, or Memoraine started twice). Close it and try again. Nothing was changed.';
/** Make a database file safe to replace: SQLite itself takes in or drops the extra files. Fails, with the file untouched, when another program has it open. */
function settle(file) {
  let db;
  try { if (fs.existsSync(file) && fs.statSync(file).size) { db = openExisting(file); db.exec('PRAGMA busy_timeout = 1500'); db.prepare('PRAGMA journal_mode = DELETE').get(); } }
  catch (e) { if (isBusy(e)) throw new Error(IN_USE); /* damaged: it is about to be replaced, and a copy was kept */ } finally { try { db?.close(); } catch { /* never opened */ } }
  for (const ext of SIDE_FILES) { try { fs.unlinkSync(file + ext); } catch (e) { if (e.code !== 'ENOENT') throw new Error(IN_USE); } }
}
const stamp = () => new Date().toISOString().replace(/[:.]/g, '-');
/** Keep an exact copy of a database that is about to be replaced, with the extra files that belong to it. */
function keepCopy(file, backupDir, name) {
  if (!fs.existsSync(file)) return;
  fs.mkdirSync(backupDir, { recursive: true });
  const to = path.join(backupDir, `${name}-${stamp()}.db`);
  for (const ext of ['', '-wal', '-journal']) if (fs.existsSync(file + ext)) fs.copyFileSync(file + ext, to + ext);
}
/**
 * Put a copy of the open database into `dir`. An existing one is kept as a dated backup. The copy is made and checked next to the
 * old file and takes its place in one step, so a failure at any point leaves the old file as it was.
 */
function copyInto(db, dir, backupDir) {
  fs.mkdirSync(dir, { recursive: true });
  const dest = path.join(dir, DB_NAME), staged = dest + '.new';
  fs.rmSync(staged, { force: true });
  try {
    db.prepare('VACUUM INTO ?').run(staged); // the whole content, also what is still in the -wal file
    if (inspect(staged)) throw new Error('The copy in that folder could not be read back, so nothing was changed.');
    keepCopy(dest, backupDir, 'before-replace');
    settle(dest);
    for (let i = 0; ; i++) {
      try { fs.renameSync(staged, dest); break; }
      catch (e) { if (i >= 10) throw ['EPERM', 'EBUSY', 'EACCES'].includes(e.code) ? new Error(IN_USE) : e; pause(100); } // a virus scanner or sync tool may be looking at the file
    }
  } catch (e) { fs.rmSync(staged, { force: true }); throw e; }
  return dest;
}
/** Once a day, a copy of the database on this computer. Only these daily copies are cleared away (the last 14 stay); copies of replaced data are kept. */
function dailyBackup(file, backupDir, today = new Date().toISOString().slice(0, 10)) {
  fs.mkdirSync(backupDir, { recursive: true });
  const dest = path.join(backupDir, `memoraine-${today}.db`);
  if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
  fs.readdirSync(backupDir).filter(f => /^memoraine-\d{4}-\d{2}-\d{2}\.db$/.test(f)).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(backupDir, f)));
}

const device = () => os.hostname();
/** Another device (or another copy of the app) that has the shared data open right now, or null. */
function otherOwner(dir, me = device(), now = Date.now()) {
  try { const l = JSON.parse(fs.readFileSync(path.join(dir, LOCK_NAME), 'utf8')); if (l && l.device && l.device !== me && now - l.at < LOCK_FRESH_MS) return l; } catch { /* no lock, or unreadable */ }
  return null;
}
const touchLock = (dir, me = device(), now = Date.now()) => { try { fs.writeFileSync(path.join(dir, LOCK_NAME), JSON.stringify({ device: me, at: now })); } catch { /* folder not writable right now */ } };
const clearLock = (dir, me = device()) => { try { const l = JSON.parse(fs.readFileSync(path.join(dir, LOCK_NAME), 'utf8')); if (l.device === me) fs.unlinkSync(path.join(dir, LOCK_NAME)); } catch { /* nothing to clear */ } };
/** Changes whenever the file is written or replaced, by anyone. '' when there is no file. */
const signature = file => { try { const s = fs.statSync(file); return `${s.mtimeMs}:${s.size}:${s.ino}`; } catch { return ''; } };

module.exports = { DB_NAME, LOCK_NAME, LOCK_FRESH_MS, resolve, active, fallbackPlace, readLocation, writeLocation, saveChoice, samePath, setJournal, hasData, openExisting, inspect, keepCopy, copyInto, dailyBackup, otherOwner, touchLock, clearLock, signature, device, pause };
