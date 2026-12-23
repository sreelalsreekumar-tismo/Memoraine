// Where the database lives. By default inside the app's own data folder; the user can pick another folder (for example one that
// Google Drive or OneDrive keeps in sync) so the same notes open on another computer or the phone. The choice is stored in
// location.json next to the app's settings, because it has to be known before the database can be opened.
const fs = require('fs'), path = require('path'), os = require('os');

const DB_NAME = 'memoraine.db', LOCK_NAME = 'memoraine.lock', LOCK_FRESH_MS = 90 * 1000;
const locationFile = userData => path.join(userData, 'location.json');
const readChoice = userData => { try { const d = JSON.parse(fs.readFileSync(locationFile(userData), 'utf8')).dir; return typeof d === 'string' ? d : ''; } catch { return ''; } };

/** The folder the data is in now: the chosen one, or the default (when the choice is gone, such as an unplugged drive, the default is NOT silently used: see `available`). */
function resolve(userData) {
  const chosen = readChoice(userData), dir = chosen || userData;
  return { dir, file: path.join(dir, DB_NAME), shared: !!chosen && path.resolve(chosen) !== path.resolve(userData), chosen, defaultDir: userData, available: fs.existsSync(dir) };
}
function saveChoice(userData, dir) {
  if (!dir || path.resolve(dir) === path.resolve(userData)) { try { fs.unlinkSync(locationFile(userData)); } catch { /* none to remove */ } return; }
  fs.writeFileSync(locationFile(userData), JSON.stringify({ dir }));
}
/** A shared folder is read by other devices and by sync tools, which do not cope with the extra -wal / -shm files: keep everything in the one file. */
function setJournal(db, shared) { db.exec(`PRAGMA journal_mode = ${shared ? 'DELETE' : 'WAL'}`); }
const hasData = dir => fs.existsSync(path.join(dir, DB_NAME));

/** Put a copy of the database file into `dir` (a checkpoint first, so the copy holds everything). An existing one is kept as a dated backup. */
function copyInto(db, dir, backupDir) {
  fs.mkdirSync(dir, { recursive: true });
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); } catch { /* not in WAL mode */ }
  const dest = path.join(dir, DB_NAME), src = db.__file;
  if (fs.existsSync(dest)) { fs.mkdirSync(backupDir, { recursive: true }); fs.copyFileSync(dest, path.join(backupDir, `before-replace-${new Date().toISOString().replace(/[:.]/g, '-')}.db`)); }
  fs.copyFileSync(src, dest);
  for (const ext of ['-wal', '-shm']) { try { fs.unlinkSync(dest + ext); } catch { /* none */ } }
  return dest;
}

const device = () => os.hostname();
/** Another device (or another copy of the app) that has the shared data open right now, or null. */
function otherOwner(dir, me = device(), now = Date.now()) {
  try { const l = JSON.parse(fs.readFileSync(path.join(dir, LOCK_NAME), 'utf8')); if (l && l.device && l.device !== me && now - l.at < LOCK_FRESH_MS) return l; } catch { /* no lock, or unreadable */ }
  return null;
}
const touchLock = (dir, me = device(), now = Date.now()) => { try { fs.writeFileSync(path.join(dir, LOCK_NAME), JSON.stringify({ device: me, at: now })); } catch { /* folder not writable right now */ } };
const clearLock = (dir, me = device()) => { try { const l = JSON.parse(fs.readFileSync(path.join(dir, LOCK_NAME), 'utf8')); if (l.device === me) fs.unlinkSync(path.join(dir, LOCK_NAME)); } catch { /* nothing to clear */ } };
const mtime = file => { try { return fs.statSync(file).mtimeMs; } catch { return 0; } };

module.exports = { DB_NAME, LOCK_NAME, LOCK_FRESH_MS, resolve, saveChoice, setJournal, hasData, copyInto, otherOwner, touchLock, clearLock, mtime, device };
