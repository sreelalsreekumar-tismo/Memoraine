const { app, BrowserWindow, ipcMain, Menu, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');

let db;
function initDb() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'memoraine.db');
  // daily backup
  if (fs.existsSync(file)) {
    const bdir = path.join(dir, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const stamp = new Date().toISOString().slice(0, 10);
    const dest = path.join(bdir, `memoraine-${stamp}.db`);
    if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
    fs.readdirSync(bdir).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(bdir, f)));
  }
  db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS pages(
      id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, title TEXT NOT NULL DEFAULT '',
      icon TEXT DEFAULT '', content TEXT DEFAULT '', text TEXT DEFAULT '',
      favorite INTEGER DEFAULT 0, trashed INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS tasks(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT DEFAULT '',
      due TEXT, priority INTEGER DEFAULT 0, status TEXT DEFAULT 'todo', repeat TEXT DEFAULT '',
      parent_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, start TEXT NOT NULL, end TEXT,
      all_day INTEGER DEFAULT 0, color TEXT DEFAULT '#2383e2', reminder INTEGER DEFAULT 10, repeat TEXT DEFAULT '');
  `);
}

ipcMain.handle('db:all', (_e, sql, params = []) => db.prepare(sql).all(...params));
ipcMain.handle('db:run', (_e, sql, params = []) => {
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
});
ipcMain.handle('export:save', async (_e, name, data) => {
  const r = await dialog.showSaveDialog({ defaultPath: name });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, data);
  return true;
});

function createWindow() {
  const win = new BrowserWindow({
    width: 1280, height: 820, title: 'Memoraine',
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true },
  });
  Menu.setApplicationMenu(null);
  if (process.env.VITE_DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

app.whenReady().then(() => { initDb(); createWindow(); });
app.on('window-all-closed', () => app.quit());
