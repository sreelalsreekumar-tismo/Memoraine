const { app, BrowserWindow, ipcMain, Menu, Tray, dialog, nativeImage, screen, nativeTheme, globalShortcut, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const { purgeTrash } = require('./schema.cjs');
const reminders = require('./reminders.cjs');
const { isMeeting } = require('./meeting.cjs');
const settingsLib = require('./settings.cjs');
const { iso } = require('./dates.cjs');
const backup = require('./backup.cjs');
const repeat = require('./repeat.cjs');
const icsLib = require('./ics.cjs');
const df = require('./datafolder.cjs');
const storeLib = require('./store.cjs');

let store, win, tray, capWin, quitting = false;
const alive = w => !!w && !w.isDestroyed();
const sendToWin = (channel, ...args) => { if (alive(win)) win.webContents.send(channel, ...args); };
const ics = icsLib.create({
  file: () => path.join(app.getPath('userData'), 'ics.json'),
  use: fn => store.use(fn),
  quiet: () => store.quiet(),
  onChange: () => sendToWin('data-changed'),
});
const CAPTURE_KEY = 'Control+Alt+N';
const toasts = [];

/** A message box. For the tests, MEMORAINE_ANSWERS ({"key": button number}) answers instead. */
const testAnswers = JSON.parse(process.env.MEMORAINE_ANSWERS || '{}');
async function ask(key, opts, signal) {
  if (key in testAnswers) return testAnswers[key];
  const box = { type: 'warning', title: 'Memoraine', noLink: true, signal, ...opts };
  return (await (alive(win) && win.isVisible() ? dialog.showMessageBox(win, box) : dialog.showMessageBox(box))).response;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));

let firstRun = false; // true only on the very first start after installing (no database yet)
let dataReady; const ready = new Promise(r => { dataReady = r; }); // the window, the tray and the pop-ups do not wait for the data; what reads or writes it does
const useData = async fn => { await ready; return store.use(fn); };
const ANY_PAGE = -1; // sent with 'data-changed' when any page may have changed, so an open editor looks again
/**
 * Open the database in the folder chosen in Settings (default: the app's own data folder).
 * A chosen folder that is not there yet gets some time first: at sign-in a cloud or network drive often appears a little later than the app.
 */
async function initDb() {
  const ud = app.getPath('userData');
  fs.mkdirSync(ud, { recursive: true });
  store = storeLib.create({ userData: ud });
  const hidden = process.argv.includes('--hidden');
  let waitUntil = Date.now() + (process.env.MEMORAINE_FOLDER_WAIT ? Number(process.env.MEMORAINE_FOLDER_WAIT) : hidden ? 120000 : 5000);
  while (!quitting) {
    const where = df.resolve(ud), file = where.file;
    let why = where.shared ? store.problemWith(where) : '', failure = '';
    if (!why) {
      firstRun = !fs.existsSync(file);
      if (where.shared) firstRun = false; // a shared folder is never a fresh install
      try { store.open(where); break; } catch (e) { why = e.why || 'unreadable'; failure = e.message; }
    }
    if (!where.shared) { // this computer's own database does not open
      const r = await ask('broken', { type: 'error', message: 'Your notes could not be opened', detail: file + '\n' + failure + '\n\nDaily copies of your data are in the backups folder.', buttons: ['Try again', 'Show the backups', 'Quit'], defaultId: 0, cancelId: 2 });
      if (r === 1) shell.openPath(store.backups);
      if (r === 2) { quitting = true; app.quit(); return; }
      continue;
    }
    if (Date.now() < waitUntil) { await sleep(1500); continue; }
    // still nothing: ask, and take the question away again if the folder turns up in the meantime
    const own = store.ownCopyDate(), gone = new AbortController();
    const look = setInterval(() => { if (!store.problemWith(where)) gone.abort(); }, 3000);
    const r = await ask('folder', { message: 'Your data folder cannot be used right now', cancelId: 0, defaultId: 0, buttons: ['Keep waiting', 'Use this computer\'s copy for now', 'Quit'],
      detail: where.dir + '\n\n' + store.why(why) + '\n\n' + (own ? 'This computer also has its own copy, last changed on ' + own.toLocaleString([], { dateStyle: 'long', timeStyle: 'short' }) + '. It may be older than the notes in your folder.' : 'This computer has no copy of its own, so you would start with empty notes.')
        + ' If you use it, what you add or change is offered to your data folder the next time Memoraine starts with the folder available.' }, gone.signal);
    clearInterval(look);
    if (gone.signal.aborted) continue;
    if (r === 2) { quitting = true; app.quit(); return; }
    if (r === 1) try { store.standIn(); break; } catch (e) { await ask('failed', { type: 'error', message: 'This computer\'s copy could not be opened', detail: e.message, buttons: ['OK'] }); }
    waitUntil = Date.now() + 60000;
  }
  if (quitting) return;
  dataReady();
  tickLock();
  await offerAway();
  if (store.quiet()) store.use(purgeTrash); // pages that sat in the Trash for 30 days go for good
}
/** Changes made on this computer while the data folder was not available: offer them now that it is back. */
async function offerAway() {
  const away = store.awayChanges(); if (!away) return;
  const r = await ask('away', { type: 'question', message: 'Add the changes you made on this computer?', cancelId: 2, defaultId: 0, buttons: ['Add them to my data folder', 'Leave them out', 'Ask again next time'],
    detail: 'Your data folder was not available from ' + new Date(away.since).toLocaleString([], { dateStyle: 'long', timeStyle: 'short' }) + ', and you changed notes, tasks, events or nudges in this computer\'s own copy.\n\nThey can be added to the data folder now. Something that was changed in both places is kept twice. Either way a copy stays in the backups folder.' });
  if (r === 2) return;
  try { store.settleAway(r === 0); sendToWin('data-changed', ANY_PAGE); }
  catch (e) { await ask('failed', { type: 'error', message: 'The changes could not be added', detail: e.message + '\n\nThey are still on this computer. Memoraine will ask again at the next start.', buttons: ['OK'] }); }
}

// ---- shared folder: one device at a time ----
// The lock file says which device is working with the data. This computer holds it while the window is on screen, not while the app sits in the tray.
let holding = false, warnedAbout = '';
function releaseLock() { if (holding) df.clearLock(store.where.dir); holding = false; warnedAbout = ''; }
async function tickLock() {
  if (!store?.where?.shared) { holding = false; warnedAbout = ''; return; }
  if (!alive(win) || !win.isVisible() || win.isMinimized()) return releaseLock();
  const dir = store.where.dir, other = df.otherOwner(dir);
  if (!other) { df.touchLock(dir); holding = true; warnedAbout = ''; return; }
  holding = false; // the lock is theirs: leave it alone
  if (warnedAbout === other.device) return;
  warnedAbout = other.device;
  const r = await ask('lock', { message: 'Memoraine is open on another device', cancelId: 0, defaultId: 0, buttons: ['Close it here', 'Use it here anyway'],
    detail: 'The data in your folder was in use on ' + other.device + ' a moment ago. Using it on two devices at the same time can lose changes. Close Memoraine there first, or go on here anyway.' });
  if (store.where?.dir !== dir) return;
  if (r === 1) { df.touchLock(dir); holding = true; warnedAbout = ''; } // taking the lock tells the other device
  else if (alive(win)) win.hide();
}
let warnedProblem = '', badPolls = 0;
/** Every few seconds: show what another device changed, and say so when the shared data cannot be reached. */
function watchData() {
  if (!store?.where) return;
  tickLock();
  const { changed, problem } = store.poll();
  if (changed) sendToWin('data-changed', ANY_PAGE);
  badPolls = problem ? badPolls + 1 : 0;
  if (!problem) warnedProblem = '';
  else if (badPolls >= 3 && !warnedProblem) { // not for the moment a sync tool needs to swap the file
    warnedProblem = problem;
    ask('problem', { message: 'Your data folder cannot be used right now', detail: store.where.dir + '\n\n' + problem + '\n\nWhat you change now is not saved. Memoraine goes on by itself when the folder is back.', buttons: ['OK'] });
  }
}

ipcMain.handle('ics:status', () => ics.status());
ipcMain.handle('ics:set', (_e, url) => ics.set(url));
ipcMain.handle('ics:sync', () => ics.sync());
ipcMain.handle('ics:remove', () => ics.remove());
ipcMain.handle('ics:setReminder', (_e, min) => ics.setReminder(Number(min)));
ipcMain.handle('db:all', (_e, sql, params = []) => useData(db => db.prepare(sql).all(...params)));
ipcMain.handle('db:run', async (_e, sql, params = []) => {
  const r = await useData(db => db.prepare(sql).run(...params)); store.edited();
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
  const dir = path.join(base, 'Memoraine export'); const n = await useData(db => backup.exportAll(db, dir)); shell.showItemInFolder(dir); return { count: n, dir };
});
ipcMain.handle('backup:import', async () => {
  const dir = await pickFolder('Choose a folder of Markdown or HTML files (a Notion export works)'); if (!dir) return null;
  const n = await useData(db => backup.importFolder(db, dir)); store.edited(); sendToWin('data-changed'); return { count: n, dir };
});
// Where the data is kept: the default folder, or one you choose (for example a Google Drive or OneDrive folder, to use the same notes on another device)
const dataInfo = () => { const w = store.where || df.resolve(app.getPath('userData')); return { dir: w.dir, defaultDir: w.defaultDir, shared: !!w.shared, fallback: !!w.fallback, chosen: w.chosen || '', file: w.file }; };
async function changeFolder(target) {
  if (!target) return null;
  await ready;
  const ud = app.getPath('userData'), home = df.samePath(target, ud);
  if (store.where.fallback && home) { // the chosen folder is gone and the user wants to stay with this computer's copy
    const r = await ask('stay', { type: 'question', message: 'Keep your data on this computer from now on?', detail: 'Memoraine stops looking for ' + store.where.chosen + ' and goes on with the notes you see now. What is in that folder stays there.', buttons: ['Keep it on this computer', 'Cancel'], defaultId: 0, cancelId: 1 });
    if (r === 0) store.stayHere();
    return dataInfo();
  }
  if (df.samePath(target, store.where.dir)) return dataInfo();
  const other = home ? null : df.otherOwner(target); // before anything is copied, closed or saved
  if (other && await ask('lock-choose', { message: 'That folder is in use on another device', detail: 'Memoraine was open with that data on ' + other.device + ' a moment ago. Close it there first: changing the folder now can lose what is being written on that device.', buttons: ['Cancel', 'Go on anyway'], defaultId: 0, cancelId: 0 }) !== 1) return null;
  const exists = df.hasData(target);
  let mode = process.env.MEMORAINE_DATA_ANSWER;
  if (!mode) {
    const r = await ask('move', exists
      ? { type: 'question', message: 'That folder already has Memoraine data', detail: 'Use the data that is there (the data you see now stays where it is), or replace it with the data you see now (a backup of the old copy is kept on this computer).', buttons: ['Use the data in that folder', 'Replace it with the data I see now', 'Cancel'], defaultId: 0, cancelId: 2 }
      : { type: 'question', message: 'Move your data to that folder?', detail: 'Your notes, tasks and events are copied there and used from there from now on.', buttons: ['Move my data there', 'Cancel'], defaultId: 0, cancelId: 1 });
    mode = exists ? ['use', 'copy', 'cancel'][r] : ['copy', 'cancel'][r];
  }
  if (!mode || mode === 'cancel') return null;
  releaseLock();
  try { store.switchTo(target, mode); }
  catch (e) { await ask('failed', { type: 'error', message: 'The folder was not changed', detail: e.message + '\n\nMemoraine goes on with ' + store.where.dir, buttons: ['OK'] }); tickLock(); return dataInfo(); }
  if (other && store.where.shared) { df.touchLock(store.where.dir); holding = true; } // the user chose to go on: tell the other device
  tickLock(); await offerAway(); sendToWin('data-changed', ANY_PAGE);
  return dataInfo();
}
ipcMain.handle('data:info', async () => { await ready; return dataInfo(); });
ipcMain.handle('data:choose', async () => changeFolder(await pickFolder('Choose a folder for your Memoraine data (a Google Drive or OneDrive folder works on every device)')));
ipcMain.handle('data:default', () => changeFolder(app.getPath('userData')));
ipcMain.handle('app:setTheme', (_e, t) => {
  const src = t === 'dark' ? 'dark' : t === 'light' ? 'light' : 'system';
  saveSettings({ appTheme: src }); // remembered so pop-ups match the app even while it sits in the tray after a restart
  nativeTheme.themeSource = src; // native title bar, scrollbars and menus follow the app theme; "system" (Auto) follows the computer
  paintBar();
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

/** Open a web address in the normal browser. The tests ask for a file with the address instead, so they never open a browser. */
function openLink(url) {
  if (!/^(https?:|mailto:)/i.test(url)) return;
  if (process.env.MEMORAINE_OPENED) fs.appendFileSync(process.env.MEMORAINE_OPENED, url + '\n'); else shell.openExternal(url);
}
function showMain(view) {
  if (!win) createWindow();
  if (win.isMinimized()) win.restore();
  win.show(); win.focus();
  if (view) win.webContents.send('navigate', view);
}

/** The app draws its own top bar in the colour of the planner's cover; Windows only adds the three buttons. */
const BAR = 32;
const barColors = () => (nativeTheme.shouldUseDarkColors ? { color: '#131c26', symbolColor: '#e5eaea' } : { color: '#e9eeec', symbolColor: '#1d2b3a' });
function paintBar() { if (alive(win)) { win.setBackgroundColor(barColors().color); win.setTitleBarOverlay({ ...barColors(), height: BAR }); } }
nativeTheme.on('updated', paintBar); // Auto: the computer switched between light and dark

function createWindow() {
  win = new BrowserWindow({
    width: 1280, height: 820, minWidth: 720, minHeight: 480, title: 'Memoraine', backgroundColor: barColors().color, icon: path.join(__dirname, 'icon.png'),
    titleBarStyle: 'hidden', titleBarOverlay: { ...barColors(), height: BAR },
    // Windows draws its shadow with the thick frame and hasShadow does not change that, so no shadow means no snapping (Win+arrow) and no window animations either.
    // Resizing by the edges still works. Chosen on purpose: the look without a shadow was preferred.
    thickFrame: false,
    show: !process.argv.includes('--hidden'),
    webPreferences: { preload: path.join(__dirname, 'preload.cjs'), contextIsolation: true, spellcheck: false },
  });
  if (process.env.VITE_DEV) win.loadURL('http://localhost:5173');
  else win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  // a link in a note must never open inside the app window (that window can read and change the database)
  win.webContents.setWindowOpenHandler(({ url }) => { openLink(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e, url) => { if (url !== win.webContents.getURL()) { e.preventDefault(); openLink(url); } });
  win.on('close', e => { if (!quitting) { e.preventDefault(); win.hide(); } }); // keep running in tray
  win.on('closed', () => { win = null; });
  for (const e of ['show', 'restore']) win.on(e, () => { if (store?.where) tickLock(); });
  for (const e of ['hide', 'minimize']) win.on(e, () => { if (store?.where) releaseLock(); });
}

// ---- pop-up at the top of the screen ----
const TOAST_W = 520, TOAST_H = 88, TOAST_MS = 10000; // long enough to notice when you glance up
let toastArea = null; // the screen the pop-ups are stacked on
function layoutToasts() {
  const workArea = toastArea || screen.getPrimaryDisplay().workArea;
  toasts.forEach((t, i) => t.setBounds({
    x: Math.round(workArea.x + (workArea.width - TOAST_W) / 2), y: workArea.y + 4 + i * (TOAST_H - 4),
    width: TOAST_W, height: TOAST_H }));
}
const toastData = new WeakMap(); // what each pop-up window shows, so Snooze can show the same thing later
function showToast({ title, sub, color, icon, snooze, kind, id, made, link }) {
  link = isMeeting(link) ? link : undefined;
  if (!toasts.length) toastArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea; // on the monitor you are working on
  const t = new BrowserWindow({
    width: TOAST_W, height: TOAST_H, frame: false, transparent: true, resizable: false, movable: false,
    alwaysOnTop: true, skipTaskbar: true, focusable: false, show: false, hasShadow: false,
    webPreferences: { preload: path.join(__dirname, 'toast-preload.cjs'), contextIsolation: true },
  });
  t.setAlwaysOnTop(true, 'screen-saver');
  toasts.push(t); layoutToasts();
  toastData.set(t.webContents, { title, sub, color, icon, kind, id, made, link });
  t.loadFile(path.join(__dirname, 'toast.html'), { query: { title, sub, color, icon, ms: String(TOAST_MS), snooze: snooze ? '1' : '0', kind: kind || '', join: link ? '1' : '0', theme: nativeTheme.shouldUseDarkColors ? 'dark' : 'light' } });
  const close = () => { if (!t.isDestroyed()) t.destroy(); };
  t.on('closed', () => { const i = toasts.indexOf(t); if (i >= 0) toasts.splice(i, 1); layoutToasts(); });
  let timer; const stay = () => { clearTimeout(timer); timer = setTimeout(close, TOAST_MS + 600); }; stay();
  t.once('ready-to-show', () => { stay(); t.showInactive(); }); // counted from when it is on screen, so a page that loads slowly still closes by itself first
  toastData.get(t.webContents).stay = stay;
}
/** Small settings the main process itself needs (the renderer keeps its look-and-feel prefs in localStorage). */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const loadSettings = () => settingsLib.load(settingsFile()), saveSettings = patch => settingsLib.save(settingsFile(), patch);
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
ipcMain.on('toast:snooze', (e, choice) => { // "10 min" or "Tomorrow" on a reminder: show it again later (kept in settings.json, so it survives a restart). Saved at once; the pop-up then folds away and closes itself
  const t = toastData.get(e.sender); if (!t) return;
  t.stay(); const s = loadSettings(); saveSettings({ snoozed: [...(s.snoozed || []), { title: t.title, sub: t.sub, color: t.color, icon: t.icon, kind: t.kind, id: t.id, made: t.made, link: t.link, at: reminders.snoozeAt(choice, new Date(), s.taskDayTime) }].slice(-50) });
});
/** Every few seconds: pop-ups whose snooze ended, and the morning brief. */
function housekeeping() {
  try {
    if (store.where && store.quiet() && store.use(db => repeat.rollForward(db))) sendToWin('data-changed'); // an unfinished repeating task never stops the series
    const s = loadSettings(), { due, rest } = reminders.splitSnoozed(s.snoozed || [], Date.now());
    if (due.length) { const wanted = store.where ? store.use(db => due.map(x => reminders.again(db, x)).filter(Boolean)) : due; saveSettings({ snoozed: rest }); if (s.popups) wanted.forEach(x => showToast({ ...x, snooze: true })); }
    if (store.where && reminders.briefDue(s, new Date())) {
      const brief = store.use(db => reminders.buildBrief(db, new Date()));
      saveSettings({ lastBrief: iso(new Date()) });
      if (s.popups) showToast(brief);
    }
  } catch (err) { console.error('housekeeping failed', err); }
}
/** "Join" on the pop-up of an online meeting: it opens in the normal browser, where you are signed in. The pop-up then folds away and closes itself. */
ipcMain.on('toast:join', e => { const t = toastData.get(e.sender); if (t?.link) { t.stay(); openLink(t.link); } });
ipcMain.on('toast:close', e => { BrowserWindow.fromWebContents(e.sender)?.destroy(); });
/** "Done" on a task's pop-up. Saved at once; the pop-up stays a few seconds so a wrong click can be undone.
 *  Pop-ups also come while the app sits in the tray, when another device may be working with the shared data: then nothing is written, or one side's changes could be lost. */
ipcMain.handle('toast:done', async e => {
  const t = toastData.get(e.sender); if (t?.kind !== 'task') return { ok: false, why: 'gone' };
  t.stay();
  try {
    await ready; const device = store.usedBy(); if (device) return { ok: false, why: 'inuse', device };
    const f = await useData(db => repeat.finishTask(db, t.id, t.title));
    if (!f) return { ok: false, why: 'gone' };
    t.finished = f; if (f.was) { store.edited(); sendToWin('data-changed'); }
    for (const w of toasts.slice()) { const o = !w.isDestroyed() && w.webContents !== e.sender && toastData.get(w.webContents); if (o && o.kind === 'task' && o.id === t.id) w.destroy(); } // a second pop-up about the same task
    return { ok: true, undo: !!f.was, nextDue: f.nextDue };
  } catch (err) { console.error('could not finish the task', err); return { ok: false, why: 'save' }; }
});
ipcMain.handle('toast:undo', async e => {
  const t = toastData.get(e.sender); if (!t?.finished) return { ok: false };
  t.stay();
  try { const device = store.usedBy(); if (device) return { ok: false, why: 'inuse', device }; await useData(db => repeat.unfinishTask(db, t.finished)); t.finished = null; store.edited(); sendToWin('data-changed'); return { ok: true }; }
  catch (err) { console.error('could not undo', err); return { ok: false }; }
});
ipcMain.on('toast:click', e => {
  if (toastData.get(e.sender)?.kind === 'nudge') { BrowserWindow.fromWebContents(e.sender)?.destroy(); return; } // a nudge has nothing to open: a click only puts it away
  showMain('calendar'); toasts.slice().forEach(t => !t.isDestroyed() && t.destroy());
});

// ---- quick capture: global hotkey opens a small box over any app ----
const escHtml = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
function openCapture() {
  if (alive(capWin)) { capWin.show(); capWin.focus(); return; }
  const { workArea } = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const W = 620, H = 192; // the box in capture.html with 10px around it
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
ipcMain.handle('capture:save', async (_e, { kind, text, due }) => {
  text = String(text || '').trim().slice(0, 2000);
  if (!text) return false;
  const pageId = await useData(db => {
    if (kind === 'task') { db.prepare('INSERT INTO tasks(title,due,notes) VALUES(?,?,?)').run(text, due || null, 'Quick capture'); return null; }
    const p = db.prepare("SELECT id,content,text FROM pages WHERE title='Inbox' AND trashed=0 ORDER BY id LIMIT 1").get();
    const stamp = new Date().toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
    const html = '<p>' + escHtml(text) + ' <em>· ' + stamp + '</em></p>';
    if (!p) return Number(db.prepare("INSERT INTO pages(title,icon,content,text) VALUES('Inbox','📥',?,?)").run(html, text).lastInsertRowid);
    db.prepare('UPDATE pages SET content=?, text=?, updated_at=CURRENT_TIMESTAMP WHERE id=?').run((p.content || '') + html, (p.text || '') + '\n' + text, p.id); return p.id;
  });
  store.edited();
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
    { label: 'Test notification', click: () => showToast({ title: 'Team stand-up', sub: 'Starts in 5 min, at 10:00', color: '#2383e2', icon: '📅' }) },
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
app.setAppUserModelId(app.isPackaged ? 'local.memoraine.app' : 'local.memoraine.dev'); // the start-up entry has this name: a development or test run must not switch off the installed app's
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => showMain());
  app.whenReady().then(() => {
    if (dropLegacyAutostart()) app.setLoginItemSettings({ openAtLogin: true, args: ['--hidden'] }); // upgrade from the old start-up entry without losing the choice
    Menu.setApplicationMenu(null);
    { const t = loadSettings().appTheme; nativeTheme.themeSource = t === 'dark' || t === 'light' ? t : 'system'; } // before any window or pop-up, so they match the app's theme
    createWindow(); createTray();
    initDb().catch(e => { console.error('opening the data failed', e); dialog.showErrorBox('Memoraine', 'Your notes could not be opened.\n\n' + e.message); }); // may take a while when the data folder is not there yet: everything else starts without it
    if (!globalShortcut.register(CAPTURE_KEY, openCapture)) console.warn('Quick capture hotkey is taken by another app');
    reminders.start(fn => (store.where ? store.use(fn) : null), t => { const on = loadSettings().popups; logReminder(t, !on); if (on) showToast({ ...t, snooze: true }); }, () => loadSettings().taskLead, () => loadSettings().taskDayTime, () => store.outside());
    setInterval(housekeeping, 15000); setTimeout(housekeeping, 3000);
    setInterval(watchData, 5000);
    ready.then(() => {
      // a new install starts with Start with Windows ON so reminders work from day one; it can be turned off in Settings and is never forced back on
      if (firstRun && app.isPackaged) { try { setAutostart(true); } catch { /* the registry may be locked down: leave it off */ } }
      ics.start();
    });
    // the app can stay open in the tray for days: look for pages past their 30 days every 6 hours
    setInterval(() => { try { if (store.where && store.quiet() && store.use(db => purgeTrash(db))) sendToWin('data-changed'); } catch { /* database busy, try again next time */ } }, 6 * 3600 * 1000);
  });
  app.on('before-quit', () => { quitting = true; });
  app.on('will-quit', () => { globalShortcut.unregisterAll(); store?.close(); });
  app.on('window-all-closed', () => { /* stay alive in tray */ });
}
