// Takes the README screenshots from the real app, using made-up demo notes in a throwaway database.
// Nothing from your own Memoraine data is read or written.
//   npm run build && npx electron scripts/screenshots.cjs
const { app, BrowserWindow, ipcMain } = require('electron');
const path = require('path');
const fs = require('fs');
const os = require('os');
const { DatabaseSync } = require('node:sqlite');
const { migrate } = require('../electron/schema.cjs');

const OUT = path.join(__dirname, '..', 'docs', 'screenshots');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'memoraine-shots-'));
app.setPath('userData', tmp);

const pad = n => String(n).padStart(2, '0');
const day = n => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };

function seed(db) {
  const section = name => Number(db.prepare('INSERT INTO sections(name) VALUES(?)').run(name).lastInsertRowid);
  const page = (title, icon, html, sec = null, parent = null) => {
    const text = html.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    return Number(db.prepare('INSERT INTO pages(title,icon,content,text,section_id,parent_id) VALUES(?,?,?,?,?,?)').run(title, icon, html, text, sec, parent).lastInsertRowid);
  };
  const study = section('Study'), work = section('Work');
  const calc = page('Calculus notes', '📐', '<h2>Limits</h2><p>A limit describes the value a function approaches as its input gets close to a point.</p><ul><li><p>One-sided limits from the left and right</p></li><li><p>Limits at infinity</p></li><li><p>Continuity: the limit equals the value</p></li></ul>'
    + '<div data-toggle="" data-open="true"><p>Worked example</p><p>The limit of (x² − 4) / (x − 2) as x approaches 2 is 4, because the fraction simplifies to x + 2.</p></div>'
    + '<div data-toggle="" data-open="false"><p>Formulas to memorise</p><p>Hidden until you open it.</p></div>'
    + '<h2>Questions for Friday</h2><p>Why does the squeeze theorem need both bounds to share a limit?</p>', study);
  page('Reading list', '📚', '<p>Books and papers to get through this term.</p>', study);
  page('Project plan', '🗂️', '<h2>Goals</h2><ul><li><p>Ship the first version by the end of the month</p></li><li><p>Weekly review every Friday</p></li></ul>', work);
  page('Weekly review', '🗓️', '<p>What went well, what to change.</p>', work);
  page('Ideas', '💡', '<p>Things to try when there is time.</p>');
  const dn = (d, text) => db.prepare("INSERT INTO pages(title,kind,day,content,text) VALUES(?,'daily',?,?,?)").run(d, d, `<p>${text}</p>`, text);
  dn(day(0), 'Finished the limits chapter. Moved the review to Thursday.'); dn(day(-2), 'Quiet day, caught up on reading.'); dn(day(-5), 'Planning session went well.'); dn(day(3), 'Remember to book the room.');
  const ev = (title, d, time, color, repeat = '') => db.prepare('INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES(?,?,?,?,?,?,?)').run(title, `${d}T${time}`, `${d}T${pad(+time.slice(0, 2) + 1)}:${time.slice(3)}`, 0, color, 10, repeat);
  ev('Calculus lecture', day(0), '14:00', '#2383e2'); ev('Study group', day(1), '17:30', '#0f7b6c'); ev('Team stand-up', day(0), '09:30', '#9065b0', 'weekly');
  ev('Dentist', day(4), '11:00', '#e03e3e'); ev('Project review', day(7), '15:00', '#d9730d');
  const task = (title, d, pri, status = 'todo') => db.prepare('INSERT INTO tasks(title,due,priority,status) VALUES(?,?,?,?)').run(title, d, pri, status);
  task('Finish problem set 4', day(0), 2); task('Email the project summary', day(0), 1); task('Book the study room', day(1), 0); task('Read chapter 6', day(3), 1);
  task('Plan next week', day(6), 0); task('Submit the form', day(-1), 2); task('Back up notes', day(-3), 0, 'done');
  return { calc };
}

app.whenReady().then(async () => {
  const db = new DatabaseSync(path.join(tmp, 'memoraine.db'));
  migrate(db);
  const { calc } = seed(db);
  ipcMain.handle('db:all', (_e, sql, p = []) => db.prepare(sql).all(...p));
  ipcMain.handle('db:run', (_e, sql, p = []) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; });
  ipcMain.handle('settings:get', () => ({ popups: true }));
  ipcMain.handle('ics:status', () => ({ connected: false, last: '', count: 0, error: '', reminder: 10 }));
  ipcMain.handle('mcp:info', () => ({ script: 'electron/mcp.cjs', exe: 'Memoraine.exe', packaged: false }));
  ipcMain.handle('app:getAutostart', () => false);
  for (const c of ['app:setTheme', 'app:setAutostart', 'export:save', 'toast:show', 'settings:set', 'ics:set', 'ics:sync', 'ics:remove', 'ics:setReminder']) ipcMain.handle(c, () => null);

  const win = new BrowserWindow({ width: 1400, height: 880, show: true, webPreferences: { preload: path.join(__dirname, '..', 'electron', 'preload.cjs'), contextIsolation: true } });
  await win.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  fs.mkdirSync(OUT, { recursive: true });
  const wait = ms => new Promise(r => setTimeout(r, ms));
  const shoot = async (name, { theme = 'light', view, tasksMode = 'list' }) => {
    await win.webContents.executeJavaScript(`localStorage.setItem('prefs', JSON.stringify({theme:'${theme}',font:'serif',size:'M',width:'normal',eyeRest:false,railLabels:true}));
      localStorage.setItem('view', JSON.stringify(${JSON.stringify(view)})); localStorage.setItem('memoraine.tasksView','${tasksMode}'); localStorage.setItem('tree','true'); localStorage.setItem('dock','true');`);
    win.webContents.reload(); await wait(1800);
    fs.writeFileSync(path.join(OUT, name + '.png'), (await win.webContents.capturePage()).toPNG());
    console.log('saved', name);
  };
  await shoot('home', { view: { kind: 'home' } });
  await shoot('page', { view: { kind: 'page', id: calc } });
  await shoot('calendar', { view: { kind: 'calendar' } });
  await shoot('tasks-board', { view: { kind: 'tasks' }, tasksMode: 'board' });
  await shoot('dark', { theme: 'dark', view: { kind: 'page', id: calc } });
  app.quit();
});
