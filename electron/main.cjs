const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, nativeImage, screen, nativeTheme } = require('electron');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const reminders = require('./reminders.cjs');

let db, win, tray, quitting = false;
const toasts = [];

function initDb() {
  const dir = app.getPath('userData');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, 'memoraine.db');
  if (fs.existsSync(file)) { // daily backup, keep last 14
    const bdir = path.join(dir, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const dest = path.join(bdir, `memoraine-${new Date().toISOString().slice(0, 10)}.db`);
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

ipcMain.handle('app:setTheme', (_e, t) => {
  nativeTheme.themeSource = t === 'dark' ? 'dark' : 'light'; // native title bar, scrollbars and menus follow the app theme
  if (win) win.setBackgroundColor(t === 'dark' ? '#161513' : '#f4f1ec');
});
ipcMain.handle('app:getAutostart', () => app.getLoginItemSettings().openAtLogin);
ipcMain.handle('app:setAutostart', (_e, on) => { app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] }); return app.getLoginItemSettings().openAtLogin; });
ipcMain.handle('toast:show', (_e, t) => { showToast({ color: '#2f7f73', icon: '🔔', ...t }); });

function showMain(view) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (view) win.webContents.send('navigate', view);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, title: 'Memoraine', backgroundColor: '#f4f1ec', icon: path.join(__dirname, 'icon.png'),
    show: !process.argv.includes('--hidden'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true },
  });
  if (process.env.VITE_DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } }); // keep running in tray
  win.on('closed', () => { win = null; });
}

// ---- top-center pill popup ----
const TOAST_W = 420, TOAST_H = 80;
function layoutToasts() {
  const { workArea } = screen.getPrimaryDisplay();
  toasts.forEach((t, i) => t.setBounds({
    x: Math.round(workArea.x + (workArea.width - TOAST_W) / 2), y: workArea.y + 4 + i * (TOAST_H - 4),
    width: TOAST_W, height: TOAST_H }));
}
function showToast({ title, sub, color, icon }) {
  const t = new BrowserWindow({
    width: TOAST_W, height: TOAST_H, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'toast-preload.cjs'), contextIsolation: true },
  });
  t.setAlwaysOnTop(true, 'screen-saver');
  toasts.push(t); layoutToasts();
  t.loadFile(path.join(__dirname, 'toast.html'), { query: { title, sub, color, icon } });
  t.once('ready-to-show', () => t.showInactive());
  const close = () => { if (!t.isDestroyed()) t.destroy(); };
  t.on('closed', () => { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); layoutToasts(); });
  setTimeout(close, 5200);
}
ipcMain.on('toast:click', () => { showMain('calendar'); toasts.slice().forEach(t => !t.isDestroyed() && t.destroy()); });

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Memoraine');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Memoraine', click: () => showMain() },
    { label: 'Open Calendar', click: () => showMain('calendar') },
    { label: 'Test notification', click: () => showToast({ title: 'Team stand-up', sub: 'Starts in 5 min · 10:00', color: '#2383e2', icon: '📅' }) },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings().openAtLogin,
      click: i => { app.setLoginItemSettings({ openAtLogin: i.checked, args: ['--hidden'] }); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', () => showMain());
  tray.on('right-click', () => tray.setContextMenu(menu())); // refresh checkbox state
}

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    initDb(); Menu.setApplicationMenu(null);
    createWindow(); createTray();
    reminders.start(() => db, showToast);
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('window-all-closed', () => { /* stay alive in tray */ });
}
