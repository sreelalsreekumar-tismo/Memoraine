const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, nativeImage, screen, nativeTheme, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { migrate, purgeTrash } = require('./schema.cjs');
const reminders = require('./reminders.cjs');
const { iso } = require('./dates.cjs');
const backup = require('./backup.cjs');
const repeat = require('./repeat.cjs');
const icsLib = require('./ics.cjs');
const df = require('./datafolder.cjs');

let db, win, tray, capWin, quitting = false;
const alive = w => !!w && !w.isDestroyed();
const sendToWin = (channel, ...args) => { if (alive(win)) win.webContents.send(channel, ...args); };
const ics = icsLib.create({
  file: () => path.join(app.getPath('userData'), 'ics.json'),
  getDb: () => db,
  onChange: () => sendToWin('data-changed'),
});
const CAPTURE_KEY = 'Control+Alt+N';
const toasts = [];

let firstRun = false; // true only on the very first start after installing (no database yet)
let where = null, lastOwnWrite = 0; // where the data is now (see datafolder.cjs), and when this app last wrote to it
/** Open the database in the folder chosen in Settings (default: the app's own data folder). */
function initDb() {
  const ud = app.getPath('userData');
  fs.mkdirSync(ud, { recursive: true });
  where = df.resolve(ud);
  if (where.shared) {
    if (!where.available) { // an unplugged drive or a disconnected sync folder
      const r = dialog.showMessageBoxSync({ type: 'warning', title: 'Memoraine', message: 'Your data folder is not available', detail: where.dir + '\n\nUse this computer\'s own folder for now? Your choice of folder is kept, and the next start tries it again.', buttons: ['Use this computer\'s folder for now', 'Quit'], defaultId: 0, cancelId: 1 });
      if (r === 1) { app.exit(0); return; }
      where = { ...where, dir: ud, file: path.join(ud, df.DB_NAME), shared: false, fallback: true };
    } else {
      const other = df.otherOwner(where.dir);
      if (other && dialog.showMessageBoxSync({ type: 'warning', title: 'Memoraine', message: 'Memoraine looks open on another device', detail: 'The data in this folder was in use on ' + other.device + ' a moment ago. Using it on two devices at the same time can lose changes. Close Memoraine there first, or open it here anyway.', buttons: ['Open anyway', 'Quit'], defaultId: 1, cancelId: 1 }) === 1) { app.exit(0); return; }
    }
  }
  const file = where.file, dir = path.dirname(file);
  firstRun = !fs.existsSync(file);
  if (fs.existsSync(file)) { // daily backup (kept on this computer), keep last 14
    const bdir = path.join(ud, 'backups');
    fs.mkdirSync(bdir, { recursive: true });
    const dest = path.join(bdir, `memoraine-${new Date().toISOString().slice(0, 10)}.db`);
    if (!fs.existsSync(dest)) fs.copyFileSync(file, dest);
    fs.readdirSync(bdir).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(bdir, f)));
  }
  fs.mkdirSync(dir, { recursive: true });
  db = new DatabaseSync(file); db.__file = file;
  db.exec('PRAGMA busy_timeout = 5000'); // the Claude helper may be writing at the same moment: wait instead of failing
  try { df.setJournal(db, where.shared); } catch { /* another program has it open: keep the mode it has */ }
  migrate(db);
  if (where.shared) df.touchLock(where.dir);
  purgeTrash(db); // pages that sat in the Trash for 30 days go for good
}

ipcMain.handle('ics:status', () => ics.status());
ipcMain.handle('ics:set', (_e, url) => ics.set(url));
ipcMain.handle('ics:sync', () => ics.sync());
ipcMain.handle('ics:remove', () => ics.remove());
ipcMain.handle('ics:setReminder', (_e, min) => ics.setReminder(Number(min)));
ipcMain.handle('db:all', (_e, sql, params = []) => db.prepare(sql).all(...params));
ipcMain.handle('db:run', (_e, sql, params = []) => {
  lastOwnWrite = Date.now();
  const r = db.prepare(sql).run(...params);
  return { changes: Number(r.changes), id: Number(r.lastInsertRowid) };
});
ipcMain.handle('export:save', async (_e, name, data) => {
  const r = await dialog.showSaveDialog({ defaultPath: name });
  if (r.canceled) return false;
  fs.writeFileSync(r.filePath, data);
  return true;
});

// Backup: every page as Markdown files in a folder you choose, and the way back in (Markdown, HTML or a Notion export)
const pickFolder = async title => process.env.MEMORAINE_PICK_DIR || ((r) => r.canceled ? null : r.filePaths[0])(await dialog.showOpenDialog({ title, properties: ['openDirectory', 'createDirectory'] }));
ipcMain.handle('backup:export', async () => {
  const base = await pickFolder('Choose where to save your pages'); if (!base) return null;
  const dir = path.join(base, 'Memoraine export'); const n = backup.exportAll(db, dir); shell.showItemInFolder(dir); return { count: n, dir };
});
ipcMain.handle('backup:import', async () => {
  const dir = await pickFolder('Choose a folder of Markdown or HTML files (a Notion export works)'); if (!dir) return null;
  const n = backup.importFolder(db, dir); sendToWin('data-changed'); return { count: n, dir };
});
// Where the data is kept: the default folder, or one you choose (for example a Google Drive or OneDrive folder, to use the same notes on another device)
const dataInfo = () => { const w = where || df.resolve(app.getPath('userData')); return { dir: w.dir, defaultDir: w.defaultDir ?? app.getPath('userData'), shared: !!w.shared, fallback: !!w.fallback, file: w.file }; };
function switchTo(target, mode) { // mode: 'use' = open what is already there, 'copy' = put this computer's data there first (a dated backup of what was there is kept)
  const ud = app.getPath('userData');
  if (path.resolve(target) === path.resolve(where.dir)) return;
  if (mode !== 'use') df.copyInto(db, target, path.join(ud, 'backups'));
  const old = where; try { db.close(); } catch { /* already closed */ }
  if (old.shared) df.clearLock(old.dir);
  df.saveChoice(ud, target); initDb(); sendToWin('data-changed');
}
async function changeFolder(target) {
  if (!target) return null;
  const exists = df.hasData(target), env = process.env.MEMORAINE_DATA_ANSWER;
  let mode;
  if (env) mode = env;
  else {
    const r = await dialog.showMessageBox(win, exists
      ? { type: 'question', title: 'Memoraine', message: 'That folder already has Memoraine data', detail: 'Use the data that is there (this computer\'s data stays where it is), or replace it with this computer\'s data (a backup of the old copy is kept).', buttons: ['Use the data in that folder', 'Replace it with this computer\'s data', 'Cancel'], defaultId: 0, cancelId: 2 }
      : { type: 'question', title: 'Memoraine', message: 'Move your data to that folder?', detail: 'Your notes, tasks and events are copied there and used from there from now on.', buttons: ['Move my data there', 'Cancel'], defaultId: 0, cancelId: 1 });
    mode = exists ? ['use', 'copy', 'cancel'][r.response] : ['copy', 'cancel'][r.response];
  }
  if (!mode || mode === 'cancel') return null;
  switchTo(target, mode); return dataInfo();
}
ipcMain.handle('data:info', () => dataInfo());
ipcMain.handle('data:choose', async () => changeFolder(await pickFolder('Choose a folder for your Memoraine data (a Google Drive or OneDrive folder works on every device)')));
ipcMain.handle('data:default', () => changeFolder(app.getPath('userData')));
ipcMain.handle('app:setTheme', (_e, t) => {
  const src = t === 'dark' ? 'dark' : t === 'light' ? 'light' : 'system';
  saveSettings({ appTheme: src }); // remembered so pop-ups match the app even while it sits in the tray after a restart
  nativeTheme.themeSource = src; // native title bar, scrollbars and menus follow the app theme; "system" (Auto) follows the computer
  if (alive(win)) win.setBackgroundColor(nativeTheme.shouldUseDarkColors ? '#161513' : '#f4f1ec');
});
ipcMain.handle('mcp:info', () => ({ script: path.join(__dirname, 'mcp.cjs'), exe: process.execPath, packaged: app.isPackaged }));
const LOGIN = { args: ['--hidden'] }; // Windows compares the start-up arguments too, so read the setting back with the same ones
// Earlier versions registered the start-up entry as "electron.app.Memoraine"; the current name is the app id. A leftover old entry kept starting the app after
// the switch was turned off, so every change removes it first (and keeps the choice the user had made).
const LEGACY_LOGIN = 'electron.app.Memoraine';
function dropLegacyAutostart() {
  if (!app.isPackaged) return false; // never touch the registry from a development run
  try {
    const was = app.getLoginItemSettings({ name: LEGACY_LOGIN, args: ['--hidden'] }).openAtLogin;
    app.setLoginItemSettings({ openAtLogin: false, name: LEGACY_LOGIN });
    return was;
  } catch { return false; }
}
function setAutostart(on) {
  dropLegacyAutostart();
  app.setLoginItemSettings({ openAtLogin: !!on, args: ['--hidden'] });
  return app.getLoginItemSettings(LOGIN).openAtLogin;
}
ipcMain.handle('app:getAutostart', () => app.getLoginItemSettings(LOGIN).openAtLogin);
ipcMain.handle('app:setAutostart', (_e, on) => setAutostart(on));
ipcMain.handle('toast:show', (_e, t) => { showToast({ color: '#2f7f73', icon: '🔔', ...t }); });

function showMain(view) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (view) win.webContents.send('navigate', view);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 480, title: 'Memoraine', backgroundColor: '#f4f1ec', icon: path.join(__dirname, 'icon.png'),
    show: !process.argv.includes('--hidden'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, spellcheck: false },
  });
  if (process.env.VITE_DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // a link in a note must never open inside the app window (that window can read and change the database)
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); if (/^(https?:|mailto:)/i.test(url)) shell.openExternal(url); } });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } }); // keep running in tray
  win.on('closed', () => { win = null; });
}

// ---- top-center pill popup ----
const TOAST_W = 420, TOAST_H = 80, TOAST_MS = 10000; // long enough to notice when you glance up
let toastArea = null; // the screen the pop-ups are stacked on
function layoutToasts() {
  const workArea = toastArea || screen.getPrimaryDisplay().workArea;
  toasts.forEach((t, i) => t.setBounds({
    x: Math.round(workArea.x + (workArea.width - TOAST_W) / 2), y: workArea.y + 4 + i * (TOAST_H - 4),
    width: TOAST_W, height: TOAST_H }));
}
const toastData = new WeakMap(); // what each pop-up window shows, so Snooze can show the same thing later
function showToast({ title, sub, color, icon, snooze }) {
  if (!toasts.length) toastArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; // on the monitor you are working on
  const t = new BrowserWindow({
    width: TOAST_W, height: TOAST_H, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'toast-preload.cjs'), contextIsolation: true },
  });
  t.setAlwaysOnTop(true, 'screen-saver');
  toasts.push(t); layoutToasts();
  toastData.set(t.webContents, { title, sub, color, icon });
  t.loadFile(path.join(__dirname, 'toast.html'), { query: { title, sub, color, icon, ms: String(TOAST_MS), snooze: snooze ? '1' : '0', theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' } });
  t.once('ready-to-show', () => t.showInactive());
  const close = () => { if (!t.isDestroyed()) t.destroy(); };
  t.on('closed', () => { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); layoutToasts(); });
  setTimeout(close, TOAST_MS + 600);
}
/** Small settings the main process itself needs (the renderer keeps its look-and-feel prefs in localStorage). */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
function loadSettings() {
  const defaults = { popups: true, taskLead: 10, taskDayTime: '09:00', appTheme: 'system', dailyBrief: true, briefTime: '08:30', lastBrief: '', snoozed: [] };
  try { return { ...defaults, ...JSON.parse(fs.readFileSync(settingsFile(), 'utf8')) }; } catch { return defaults; }
}
function saveSettings(patch) {
  if (patch.taskLead !== undefined && !reminders.TASK_LEADS.includes(patch.taskLead)) delete patch.taskLead; // only the offered choices
  if (patch.taskDayTime !== undefined && !reminders.DAY_TIMES.includes(patch.taskDayTime)) delete patch.taskDayTime;
  if (patch.briefTime !== undefined && !reminders.BRIEF_TIMES.includes(patch.briefTime)) delete patch.briefTime;
  if (patch.dailyBrief !== undefined) patch.dailyBrief = !!patch.dailyBrief;
  const s = { ...loadSettings(), ...patch }; fs.writeFileSync(settingsFile(), JSON.stringify(s)); return s; }
ipcMain.handle('settings:get', () => loadSettings());
ipcMain.handle('settings:set', (_e, patch) => { const s = saveSettings(patch); setTimeout(housekeeping, 200); return s; });

/** Every reminder that fires is written to reminders.log (kept small) so a missed pop-up can be traced. */
function logReminder(t, muted) {
  try {
    const f = path.join(app.getPath('userData'), 'reminders.log');
    if (fs.existsSync(f) && fs.statSync(f).size > 100000) fs.writeFileSync(f, '');
    fs.appendFileSync(f, `${new Date().toLocaleString()}  ${muted ? '(pop-ups off) ' : ''}${t.title} | ${t.sub}
`);
  } catch { /* logging must never break a reminder */ }
}
ipcMain.on('toast:snooze', (e, choice) => { // "10 min" or "Tomorrow" on a reminder: show it again later (kept in settings.json, so it survives a restart)
  const t = toastData.get(e.sender); if (!t) return;
  const s = loadSettings(); saveSettings({ snoozed: [...(s.snoozed || []), { ...t, at: reminders.snoozeAt(choice, new Date(), s.taskDayTime) }].slice(-50) });
  const w = BrowserWindow.fromWebContents(e.sender); if (w && !w.isDestroyed()) w.destroy();
});
/** Every few seconds: pop-ups whose snooze ended, and the morning brief. */
function housekeeping() {
  try {
    if (db && repeat.rollForward(db)) sendToWin('data-changed'); // an unfinished repeating task never stops the series
    const s = loadSettings(), { due, rest } = reminders.splitSnoozed(s.snoozed || [], Date.now());
    if (due.length) { saveSettings({ snoozed: rest }); if (s.popups) due.forEach(x => showToast({ ...x, snooze: true })); }
    if (db && reminders.briefDue(s, new Date())) {
      saveSettings({ lastBrief: iso(new Date()) });
      if (s.popups) showToast(reminders.buildBrief(db, new Date()));
    }
  } catch (err) { console.error('housekeeping failed', err); }
}
ipcMain.on('toast:click', () => { showMain('calendar'); toasts.slice().forEach(t => !t.isDestroyed() && t.destroy()); });

// ---- quick capture: global hotkey opens a small box over any app ----
const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function openCapture() {
  if (alive(capWin)) { capWin.show(); capWin.focus(); return; }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const W = 560, H = 150;
  capWin = new BrowserWindow({
    width: W, height: H, x: Math.round(workArea.x + (workArea.width - W) / 2), y: Math.round(workArea.y + workArea.height * 0.22),
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, hasShadow: false, show: false,
    webPreferences: { preload: path.join(__dirname, 'capture-preload.cjs'), contextIsolation: true, spellcheck: false },
  });
  capWin.setAlwaysOnTop(true, 'screen-saver');
  capWin.loadFile(path.join(__dirname, 'capture.html'));
  capWin.once('ready-to-show', () => {
    app.focus({ steal: true }); capWin.show(); capWin.focus();
    // Windows may refuse focus when another app is in front; never leave an unfocused always-on-top box on screen
    setTimeout(() => {
      if (!alive(capWin) || capWin.isFocused()) return;
      capWin.focus();
      setTimeout(() => { if (alive(capWin) && !capWin.isFocused()) capWin.close(); }, 500);
    }, 300);
  });
  capWin.on('closed', () => { capWin = null; });
}
ipcMain.on('capture:close', () => { if (alive(capWin)) capWin.close(); });
ipcMain.handle('capture:save', (_e, { kind, text, due }) => {
  text = String(text || '').trim().slice(0, 2000);
  if (!text) return false;
  let pageId = null;
  if (kind === 'task') db.prepare('INSERT INTO tasks(title,due,notes) VALUES(?,?,?)').run(text, due || null, 'Quick capture');
  else {
    const p = db.prepare("SELECT id,content,text FROM pages WHERE title='Inbox' AND trashed=0 ORDER BY id LIMIT 1").get();
    const stamp = new Date().toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const html = '<p>' + escHtml(text) + ' <em>· ' + stamp + '</em></p>';
    if (p) db.prepare('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run((p.content || '') + html, (p.text || '') + '\n' + text, p.id), pageId = p.id;
    else pageId = Number(db.prepare("INSERT INTO pages(title,icon,content,text) VALUES('Inbox','📥',?,?)").run(html, text).lastInsertRowid);
  }
  sendToWin('data-changed', pageId);
  return true;
});

function createTray() {
  tray = new Tray(nativeImage.createFromPath(path.join(__dirname, 'icon.png')).resize({ width: 16, height: 16 }));
  tray.setToolTip('Memoraine');
  const menu = () => Menu.buildFromTemplate([
    { label: 'Open Memoraine', click: () => showMain() },
    { label: 'Open Calendar', click: () => showMain('calendar') },
    { label: 'Quick capture\tCtrl+Alt+N', click: () => openCapture() },
    { label: 'Pop-up reminders', type: 'checkbox', checked: loadSettings().popups, click: i => saveSettings({ popups: i.checked }) },
    { label: 'Test notification', click: () => showToast({ title: 'Team stand-up', sub: 'Starts in 5 min · 10:00', color: '#2383e2', icon: '📅' }) },
    { type: 'separator' },
    { label: 'Start with Windows', type: 'checkbox', checked: app.getLoginItemSettings(LOGIN).openAtLogin,
      click: i => { i.checked = setAutostart(i.checked); } },
    { type: 'separator' },
    { label: 'Quit', click: () => { quitting = true; app.quit(); } },
  ]);
  tray.setContextMenu(menu());
  tray.on('click', () => showMain());
  tray.on('right-click', () => tray.setContextMenu(menu())); // refresh checkbox state
}

// Must match build.appId in package.json: Windows uses it to group the running window with the pinned taskbar icon and Start tile.
app.setAppUserModelId('local.memoraine.app');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    if (dropLegacyAutostart()) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); // upgrade from the old start-up entry without losing the choice
    initDb(); Menu.setApplicationMenu(null);
    { const t = loadSettings().appTheme; nativeTheme.themeSource = t === 'dark' || t === 'light' ? t : 'system'; } // before any window or pop-up, so they match the app's theme
    // a new install starts with Start with Windows ON so reminders work from day one; it can be turned off in Settings and is never forced back on
    if (firstRun && app.isPackaged) { try { setAutostart(true); } catch { /* the registry may be locked down: leave it off */ } }
    createWindow(); createTray();
    if (!globalShortcut.register(CAPTURE_KEY, openCapture)) console.warn('Quick capture hotkey is taken by another app');
    reminders.start(() => db, t => { const on = loadSettings().popups; logReminder(t, !on); if (on) showToast({ ...t, snooze: true }); }, () => loadSettings().taskLead, () => loadSettings().taskDayTime);
    ics.start();
    setInterval(housekeeping, 15000); setTimeout(housekeeping, 3000);
    // shared folder: say that this device has the data open, and notice when another device changed the file (a sync tool replaced it)
    let seen = where && df.mtime(where.file);
    setInterval(() => { try { if (!where?.shared) { seen = 0; return; } df.touchLock(where.dir); const m = df.mtime(where.file); if (seen && m !== seen && Date.now() - lastOwnWrite > 4000) sendToWin('data-changed'); seen = m; } catch { /* folder busy */ } }, 5000);
    // the app can stay open in the tray for days: look for pages past their 30 days every 6 hours
    setInterval(() => { try { if (purgeTrash(db)) sendToWin('data-changed'); } catch { /* database busy, try again next time */ } }, 6 * 3600 * 1000);
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); try { if (where?.shared) df.clearLock(where.dir); } catch { /* ignore */ } });
  app.on('window-all-closed', () => { /* stay alive in tray */ });
}
