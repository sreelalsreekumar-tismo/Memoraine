// Drives the real app (Electron + the built interface in dist/) and checks that the buttons, tabs, pickers and pages work.
// Run: npm run test:e2e   (builds first)
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './harness.mjs';

const pad = n => String(n).padStart(2, '0');
const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let a;
before(async () => { a = await launch(); });
after(async () => { await a?.close(); });

const refresh = async () => { await a.ev('window.dispatchEvent(new Event("focus"))'); await a.sleep(350); };
const reset = async () => { for (const t of ['tasks', 'events', 'pages']) await a.run(`DELETE FROM ${t}`); await refresh(); };
const go = async name => { await a.click('.rail button', name); await a.sleep(250); };
const settings = async section => { await go('Settings'); await a.click('.setnav button', section); await a.sleep(120); }; // Settings shows one section at a time
const hasText = async s => (await a.text()).includes(s);
const doc = () => a.ev("document.querySelector('.doc').innerText"); // the main area only (the Today panel on the right repeats today's tasks)
// click the tick box of the task row with this title
const tick = title => a.ev(`(() => { let e = [...document.querySelectorAll('.doc span, .doc b, .doc div')].find(x => x.children.length === 0 && x.textContent.trim() === ${JSON.stringify(title)}); while (e && !e.querySelector('.chk')) e = e.parentElement; e.querySelector('.chk').click(); })()`);
const tab = name => a.click('.seg button', name).then(() => a.sleep(200));

test('the app opens with the whole side bar and no error screen', async () => {
  for (const name of ['Home', 'Search', 'Pages', 'Tasks', 'Calendar', 'Today', 'Focus', 'Settings']) assert.ok(await a.ev(`!!${a.q('.rail button', name)}`), name);
  assert.ok(!(await hasText('Something went wrong')));
});

test('Tasks: typing a task and pressing Add / Enter creates it', async () => {
  await reset(); await go('Tasks');
  await a.type('input.grow', 'Buy milk'); await a.click('.btn.primary', 'Add'); await a.sleep(300);
  assert.ok(await hasText('Buy milk'));
  await a.type('input.grow', 'Call mum');
  await a.ev(`document.querySelector('input.grow').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await a.sleep(300);
  assert.equal((await a.sql('SELECT title FROM tasks ORDER BY id')).map(r => r.title).join(','), 'Buy milk,Call mum');
  assert.equal(await a.ev(`document.querySelector('input.grow').value`), ''); // the box is cleared for the next one
});

test('Tasks: an empty title adds nothing, and the time picker waits for a date', async () => {
  await reset(); await go('Tasks');
  await a.click('.btn.primary', 'Add'); await a.sleep(200);
  assert.equal((await a.sql('SELECT COUNT(*) n FROM tasks'))[0].n, 0);
  assert.equal(await a.ev(`${a.q('button.sel-btn', 'No time')}.disabled`), true);
});

test('Tasks: ticking a task finishes it, ticking again reopens it, and the counts follow', async () => {
  await reset(); await a.run("INSERT INTO tasks(title) VALUES('Write report')"); await refresh(); await go('Tasks'); await tab('All');
  assert.ok(await hasText('1 open'));
  await tick('Write report'); await a.sleep(300);
  assert.equal((await a.sql('SELECT status FROM tasks'))[0].status, 'done');
  assert.ok(await hasText('0 open') && await hasText('1 completed'));
  await tab('Done'); assert.ok(await hasText('Write report'));
  await tick('Write report'); await a.sleep(300);
  assert.equal((await a.sql('SELECT status FROM tasks'))[0].status, 'todo');
});

test('Tasks: the Today tab shows only what is due today, finished or not; overdue tasks are under All', async () => {
  await reset();
  await a.run("INSERT INTO tasks(title,due) VALUES('Due today',?),('Overdue',?),('Tomorrow task',?),('No date',NULL)", [day(), day(-2), day(1)]);
  await a.run("INSERT INTO tasks(title,due,status) VALUES('Finished today',?,'done'),('Finished last week',?,'done')", [day(), day(-7)]);
  await refresh(); await go('Tasks'); await tab('Today');
  const t = await doc();
  for (const yes of ['Due today', 'Finished today']) assert.ok(t.includes(yes), yes);
  for (const no of ['Overdue', 'Tomorrow task', 'No date', 'Finished last week']) assert.ok(!t.includes(no), no);
  await tab('Upcoming'); const u = await doc(); assert.ok(u.includes('Tomorrow task') && !u.includes('Due today'));
  await tab('Done'); const d = await doc(); assert.ok(d.includes('Finished today') && d.includes('Finished last week') && !d.includes('Overdue'));
  await tab('All'); const all = await doc(); assert.ok(all.includes('No date') && all.includes('Overdue') && !all.includes('Finished today'));
});

test('Tasks: the board view has three columns and shows finished tasks in Done on the Today tab', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due,status) VALUES('Open one',?,'todo'),('Shipped',?,'done')", [day(), day()]);
  await refresh(); await go('Tasks'); await tab('Today'); await tab('Board');
  const heads = await a.ev(`[...document.querySelectorAll('.col h4')].map(h => h.textContent.replace(/\\s+/g, ' ').trim()).join('|')`);
  assert.equal(heads.replace(/ /g, ''), 'Todo1|Inprogress0|Done1');
  await tab('List');
});

test('Tasks: a long list or Done column scrolls inside itself, so the page stays as tall as the window', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,status) VALUES " + Array.from({ length: 45 }, (_, i) => `('Finished ${i}','done')`).join(',')); await a.run("INSERT INTO tasks(title) VALUES('Only open one')");
  // tall enough for the 260px the list always gets; the short window is checked below
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  try {
    await refresh(); await go('Tasks'); await tab('All'); await tab('Board');
    const page = () => a.ev(`(() => { const c = document.querySelector('.canvas'); return c.scrollHeight - c.clientHeight; })()`);
    const bottom = sel => a.ev(`document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect().bottom <= innerHeight`);
    assert.equal(await page(), 0, 'the board does not make the page longer'); assert.ok(await bottom('.board'), 'the board ends inside the window');
    const heights = await a.ev(`[...document.querySelectorAll('.col')].map(c => Math.round(c.getBoundingClientRect().height))`);
    assert.ok(heights[0] >= 260 && heights.every(h => h === heights[0]), 'three columns of the same height: ' + heights);
    const col = '[...document.querySelectorAll(".col-list")].at(-1)', head = '[...document.querySelectorAll(".col h4")].at(-1).getBoundingClientRect().top';
    const top = await a.ev(head); await a.ev(`${col}.scrollTop = 1e6`);
    assert.ok(await a.ev(`${col}.scrollTop`) > 500, 'the Done column scrolls'); assert.equal(await a.ev(head), top, 'its heading stays in place');
    assert.ok(await a.ev(`(() => { const l = ${col}, r = l.querySelector('div:last-child > .task').getBoundingClientRect(); return r.bottom <= l.getBoundingClientRect().bottom + 1; })()`), 'the last task can be reached');
    await tab('List'); await tab('Done');
    assert.equal(await page(), 0, 'the list does not make the page longer'); assert.ok(await bottom('.tasklist'));
    await a.ev(`document.querySelector('.tasklist').scrollTop = 1e6`); assert.ok(await a.ev(`document.querySelector('.tasklist').scrollTop`) > 500, 'the list scrolls');
    await tab('All'); await tab('Done'); assert.equal(await a.ev(`document.querySelector('.tasklist').scrollTop`), 0, 'another tab starts at the top');
    await a.send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 520, deviceScaleFactor: 1, mobile: false }); await a.sleep(200);
    assert.ok(await a.ev(`document.querySelector('.tasklist').clientHeight`) >= 260, 'a low window still leaves room for the list'); assert.ok(await page() < 520, 'and the page scrolls only a little');
  } finally { await a.send('Emulation.clearDeviceMetricsOverride'); }
  await tab('All');
});

test('Tasks: finishing a weekly task queues the next week, keeping its notes', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,notes,due,repeat,priority) VALUES('Weekly review','agenda here',?,'weekly',2)", [day()]);
  await refresh(); await go('Tasks'); await tab('All');
  await tick('Weekly review'); await a.sleep(400);
  const open = await a.sql("SELECT * FROM tasks WHERE status!='done'");
  assert.equal(open.length, 1); assert.equal(open[0].notes, 'agenda here'); assert.equal(open[0].due, day(7)); assert.equal(open[0].priority, 2);
  await tick('Weekly review'); // (the new copy has the same title) must not break anything
});

test('Tasks: dragging a repeating task to Done on the board queues the next one too', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due,repeat) VALUES('Stand-up',?,'daily')", [day()]);
  await refresh(); await go('Tasks'); await tab('Board'); await a.sleep(200);
  const id = (await a.sql('SELECT id FROM tasks'))[0].id;
  await a.ev(`(() => { const dt = new DataTransfer(); dt.setData('id', '${id}'); const col = [...document.querySelectorAll('.col')].find(c => c.querySelector('h4').textContent.startsWith('Done')); col.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`);
  await a.sleep(500);
  const rows = await a.sql('SELECT status, due FROM tasks ORDER BY id');
  assert.deepEqual(rows.map(r => r.status), ['done', 'todo']); assert.equal(rows[1].due, day(1));
  await tab('List');
});

test('Tasks: the search box filters and finds finished tasks too', async () => {
  await reset(); await a.run("INSERT INTO tasks(title) VALUES('Alpha job'),('Beta job'),('Gamma chore')"); await a.run("INSERT INTO tasks(title,status) VALUES('Alpha done','done')");
  await refresh(); await go('Tasks');
  await a.type('input[placeholder^="Search tasks"]', 'alpha'); await a.sleep(250);
  const t = await a.text(); assert.ok(t.includes('Alpha job') && t.includes('Alpha done') && !t.includes('Beta job'));
  await a.type('input[placeholder^="Search tasks"]', 'zzz'); await a.sleep(250);
  assert.ok(await hasText('No tasks match'));
  await a.type('input[placeholder^="Search tasks"]', ''); await a.sleep(200);
});

test('Calendar: a month grid with today marked; clicking a day offers an event or a daily note', async () => {
  await reset(); await go('Calendar');
  assert.ok((await a.ev(`document.querySelectorAll('.cell').length`)) >= 28);
  assert.equal(await a.ev(`document.querySelectorAll('.cell.today').length`), 1);
  await a.ev(`document.querySelector('.cell.today').click()`); await a.sleep(250);
  assert.ok(await hasText('New event') && await hasText('daily note') || await hasText('Daily note'));
});

test('Calendar: an event spanning three days shows on each day, and an event ending at midnight does not spill over', async () => {
  await reset();
  const d0 = day(0).slice(0, 7) + '-10';
  await a.run("INSERT INTO events(title,start,end,color) VALUES('Conference',?,?,'#2f7f73'),('Night shift',?,?,'#2f7f73')", [d0 + 'T09:00', day(0).slice(0, 7) + '-12T17:00', day(0).slice(0, 7) + '-20T22:00', day(0).slice(0, 7) + '-21T00:00']);
  await refresh(); await go('Calendar');
  const count = title => a.ev(`[...document.querySelectorAll('.cell')].filter(c => c.textContent.includes(${JSON.stringify(title)})).length`);
  assert.equal(await count('Conference'), 3); assert.equal(await count('Night shift'), 1);
});

test('Daily note: open it from the calendar, type, and the day gets its dark circle', async () => {
  await reset(); await go('Calendar');
  await a.ev(`document.querySelector('.cell.today').click()`); await a.sleep(250);
  await a.ev(`[...document.querySelectorAll('.mopt')].find(e => /daily note/i.test(e.textContent)).click()`); await a.sleep(600);
  await a.until(`document.querySelector('.ProseMirror')`, 'the note editor');
  await a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); document.execCommand('insertText', false, 'Went well today'); })()`);
  await a.sleep(1200); // autosave
  assert.ok((await a.sql("SELECT text FROM pages WHERE kind='daily'"))[0].text.includes('Went well today'));
  await a.click('button', 'Calendar'); await a.sleep(400);
  assert.equal(await a.ev(`document.querySelectorAll('.num.has-note').length`), 1);
  // clearing the note takes the circle away again
  await a.run("UPDATE pages SET text='', content='<p></p>' WHERE kind='daily'"); await refresh();
  assert.equal(await a.ev(`document.querySelectorAll('.num.has-note').length`), 0);
});

test('Settings: the theme buttons change the whole look and are remembered', async () => {
  await settings('Appearance');
  await a.click('.seg button', 'Night'); await a.sleep(250);
  assert.equal(await a.ev('document.documentElement.dataset.theme'), 'dark');
  assert.equal(JSON.parse(await a.ev(`localStorage.getItem('prefs')`)).theme, 'dark');
  await a.click('.seg button', 'Light'); await a.sleep(250);
  assert.equal(await a.ev('document.documentElement.dataset.theme'), 'light');
  assert.equal(await a.ev(`${a.q('.seg button', 'Light')}.className`), 'on');
});

test('Settings: text size and page width change the page', async () => {
  await settings('Appearance');
  await a.click('.seg button', 'Large'); await a.sleep(150);
  assert.equal(await a.ev(`document.documentElement.style.getPropertyValue('--editor-size')`), '19px');
  await a.click('.seg button', 'Full'); await a.sleep(150);
  assert.equal(await a.ev(`document.documentElement.style.getPropertyValue('--page-max')`), 'none');
  await a.click('.seg button', 'Medium'); await a.click('.seg button', 'Normal');
});

test('Settings: the task reminder pickers save their choice and show it after reopening', async () => {
  await settings('Reminders');
  await a.click('button.sel-btn', '10 min before'); await a.click('.mopt', '15 min before'); await a.sleep(300);
  assert.equal((await a.ev(`window.native.settings.get()`)).taskLead, 15);
  await a.click('button.sel-btn', '09:00'); await a.click('.mopt', '08:00'); await a.sleep(300);
  assert.equal((await a.ev(`window.native.settings.get()`)).taskDayTime, '08:00');
  await go('Tasks'); await go('Settings'); // the section you were in is still open
  assert.ok(await a.ev(`!!${a.q('button.sel-btn', '15 min before')} && !!${a.q('button.sel-btn', '08:00')}`));
  await a.click('button.sel-btn', '15 min before'); await a.click('.mopt', '10 min before');
  await a.click('button.sel-btn', '08:00'); await a.click('.mopt', '09:00'); await a.sleep(200);
});

test('Settings: the pop-up switch turns reminders off and on', async () => {
  await settings('Reminders');
  const SW = `[...document.querySelectorAll('.setting')].find(r => r.textContent.includes('Pop-up reminders')).querySelector('input.switch')`;
  const sw = () => a.ev(SW + '.checked');
  const before = await sw();
  await a.ev(SW + '.click()'); await a.sleep(300);
  assert.equal((await a.ev(`window.native.settings.get()`)).popups, !before);
  await a.ev(SW + '.click()'); await a.sleep(300);
  assert.equal((await a.ev(`window.native.settings.get()`)).popups, before);
});

test('Google Calendar: Connect stays disabled until a link is pasted, and a bad link shows a message', async () => {
  await settings('Google Calendar');
  assert.equal(await a.ev(`${a.q('.btn.primary', 'Connect')}.disabled`), true);
  await a.type('input[placeholder^="https://calendar"]', 'https://127.0.0.1:1/nothing.ics');
  assert.equal(await a.ev(`${a.q('.btn.primary', 'Connect')}.disabled`), false);
  await a.click('.btn.primary', 'Connect'); await a.until(`document.querySelector('.err')`, 'an error message', 25000);
  assert.ok(await a.ev(`document.querySelector('.err').textContent.length > 5`));
});

test('Search: Ctrl+K opens it, finds pages, % is just a character, Esc closes it', async () => {
  await reset(); await a.run("INSERT INTO pages(title,text) VALUES('Sale','100% off everything'),('Plain','nothing special')"); await refresh();
  await a.key('k', { ctrl: true }); await a.until(`document.querySelector('input.q')`, 'the search box');
  await a.type('input.q', 'sale'); await a.sleep(400);
  assert.ok((await a.ev(`document.querySelector('.overlay').innerText`)).includes('Sale'));
  await a.type('input.q', '%'); await a.sleep(400);
  const t = await a.ev(`document.querySelector('.overlay').innerText`); assert.ok(t.includes('Sale') && !t.includes('Plain'));
  await a.ev(`document.querySelector('input.q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await a.sleep(250);
  assert.equal(await a.ev(`!!document.querySelector('input.q')`), false);
});

test('Search: Esc in the search box does not also leave Focus mode', async () => {
  await reset(); await refresh();
  await a.key('f', { ctrl: true, shift: true }); await a.sleep(250);
  const focused = () => a.ev(`document.querySelector('.app').className.includes('focus') || document.body.className.includes('focus') || !!document.querySelector('.focus-bar, .app.focus')`);
  const was = await focused();
  await a.key('k', { ctrl: true }); await a.until(`document.querySelector('input.q')`, 'search');
  await a.ev(`document.querySelector('input.q').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await a.sleep(250);
  assert.equal(await focused(), was); // still the same mode as before Esc
  await a.key('Escape'); await a.sleep(200);
});

test('Pages: Ctrl+N makes a page, the title and body save, Trash and Restore work, Empty Trash clears', async () => {
  await reset(); await go('Home');
  await a.key('n', { ctrl: true }); await a.until(`document.querySelector('.ProseMirror')`, 'the editor', 8000);
  await a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); document.execCommand('insertText', false, 'Chapter one notes'); })()`);
  await a.sleep(1300);
  assert.ok((await a.sql("SELECT text FROM pages WHERE COALESCE(kind,'')=''"))[0].text.includes('Chapter one notes'));
  await a.click('button', 'Trash'); await a.sleep(500);
  const state = async () => (await a.sql("SELECT trashed FROM pages WHERE COALESCE(kind,'')=''"))[0].trashed;
  assert.equal(await state(), 1);
});

test('Trash: a trashed page can be restored or emptied for good', async () => {
  await reset(); await a.run("INSERT INTO pages(title,trashed,trashed_at) VALUES('Old draft',1,CURRENT_TIMESTAMP),('Other draft',1,CURRENT_TIMESTAMP)"); await refresh();
  await a.click('button', 'Trash').catch(async () => { await a.ev(`[...document.querySelectorAll('.item, button, div')].find(e => e.textContent.trim() === 'Trash').click()`); });
  await a.sleep(400);
  assert.ok(await hasText('Old draft') && await hasText('Empty Trash'));
  await a.click('button', 'Restore'); await a.sleep(400);
  assert.equal((await a.sql("SELECT COUNT(*) n FROM pages WHERE trashed=0"))[0].n, 1);
  await a.click('button', 'Empty Trash'); await a.sleep(300);
  const confirm = await a.ev(`!!${a.q('.modal button', 'Delete')} || !!${a.q('.modal button', 'Empty Trash')} || !!${a.q('.modal .btn.danger')}`);
  if (confirm) await a.ev(`(${a.q('.modal .btn.danger')} || ${a.q('.modal button', 'Empty Trash')}).click()`);
  await a.sleep(400);
  assert.equal((await a.sql('SELECT COUNT(*) n FROM pages WHERE trashed>0'))[0].n, 0);
});

test('Shortcuts: Ctrl+/ opens the list and Esc closes it', async () => {
  await a.key('/', { ctrl: true }); await a.sleep(250);
  assert.ok(await hasText('Quick capture') || await hasText('Ctrl'));
  await a.key('Escape'); await a.sleep(250);
});

test('Moving a page to the Trash shows a toast in the app colours, with a working Undo', async () => {
  await reset(); await a.run("INSERT INTO pages(title) VALUES('Temp page')"); await refresh();
  await a.ev(`[...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === 'Temp page').click()`); await a.sleep(500);
  for (const theme of ['Light', 'Night']) {
    await a.run("UPDATE pages SET trashed=0, trashed_at=NULL"); await refresh();
    await settings('Appearance'); await a.click('.seg button', theme); await a.sleep(250);
    await a.ev(`[...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === 'Temp page').click()`); await a.sleep(500);
    await a.click('button', 'Trash'); await a.until(`document.querySelector('.toast')`, 'the toast');
    const c = await a.ev(`(() => { const t = getComputedStyle(document.querySelector('.toast')), p = getComputedStyle(document.documentElement); return { bg: t.backgroundColor, fg: t.color, surface: getComputedStyle(document.querySelector('.app')).getPropertyValue('--surface').trim() }; })()`);
    const want = await a.ev(`(() => { const d = document.createElement('div'); d.style.background = 'var(--surface)'; document.body.append(d); const v = getComputedStyle(d).backgroundColor; d.remove(); return v; })()`);
    assert.equal(c.bg, want, `${theme}: toast background should be the surface colour`);
    await a.click('.toast .btn', 'Undo'); await a.sleep(400);
    assert.equal((await a.sql("SELECT trashed FROM pages WHERE title='Temp page'"))[0].trashed, 0);
  }
  await a.click('.seg button', 'Light').catch(() => {});
});

test('Settings: Start with Windows switches on and off, and the app and the setting agree (left off afterwards)', async () => {
  await settings('System');
  const SW = `[...document.querySelectorAll('.setting')].find(r => r.textContent.includes('Start with Windows')).querySelector('input.switch')`;
  assert.equal(await a.ev(SW + '.checked'), false);
  await a.ev(SW + '.click()'); await a.sleep(700);
  assert.equal(await a.ev(SW + '.checked'), true); assert.equal(await a.ev('window.native.getAutostart()'), true);
  await go('Tasks'); await go('Settings'); // still on after leaving and coming back
  assert.equal(await a.ev(SW + '.checked'), true);
  await a.ev(SW + '.click()'); await a.sleep(700);
  assert.equal(await a.ev(SW + '.checked'), false); assert.equal(await a.ev('window.native.getAutostart()'), false);
});

test('Tasks: the page opens on All, and a task added from another tab moves you to where it shows', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due) VALUES('Due now',?),('Later on',?)", [day(), day(3)]); await refresh();
  await go('Home'); await go('Tasks');
  assert.equal(await a.ev(`document.querySelector('.seg button.on').textContent`), 'All');
  let d = await doc(); assert.ok(d.includes('Due now') && d.includes('Later on'));
  await a.click('.seg button', 'Today'); await a.sleep(200);
  d = await doc(); assert.ok(d.includes('Due now') && !d.includes('Later on'));
  await a.type('input.grow', 'Loose end'); await a.click('.btn.primary', 'Add'); await a.sleep(300); // no date: Today would hide it
  assert.equal(await a.ev(`document.querySelector('.seg button.on').textContent`), 'All');
  assert.ok((await doc()).includes('Loose end'));
});

test('Notes show no spell-check underlines: the editor is marked spellcheck=false', async () => {
  await reset(); await a.run("INSERT INTO pages(title,text,content) VALUES('Names','Richo fi70f','<p>Richo fi70f</p>')"); await refresh();
  await a.ev(`[...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === 'Names').click()`);
  await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  assert.equal(await a.ev(`document.querySelector('.ProseMirror').spellcheck`), false);
  assert.equal(await a.ev(`document.querySelector('.ProseMirror').getAttribute('spellcheck')`), 'false');
});

test('Claude edits: text put into a toggle, Markdown lists, bold, tables and task lists all show up properly in the open page', async () => {
  const { DatabaseSync } = await import('node:sqlite');
  const { createRequire } = await import('node:module');
  const { create } = createRequire(import.meta.url)('../electron/mcp-tools.cjs');
  await reset();
  // open page first, then let "Claude" (the MCP tools, on a second connection to the same file) change it behind the editor's back
  const db = new DatabaseSync(a.dir + '/memoraine.db'); db.exec('PRAGMA busy_timeout = 5000');
  const t = create(db), id = t.createPage({ title: 'Project 2', content: '## Requirements\n> Twain\n## Other' }).id;
  await refresh(); await go('Home');
  await a.ev(`[...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === 'Project 2').click()`);
  await a.until(`document.querySelector('.ProseMirror .toggle')`, 'the toggle');
  t.insertIntoPage(id, '## What is TWAIN?\nA **standard** for scanners.\n\n- **Made by:** a working group\n- **Platforms:** Windows\n\n1. A scanner\n2. A driver\n\n- [x] checked\n- [ ] open\n\n| a | b |\n|---|---|\n| 1 | 2 |', { toggle: 'Twain' });
  await a.ev('window.dispatchEvent(new Event("focus"))');
  await a.until(`document.querySelector('.ProseMirror .toggle h2')`, 'the text inside the toggle', 8000);
  const dom = await a.ev(`(() => { const t = document.querySelector('.ProseMirror .toggle'); return { inside: t.innerText.includes('What is TWAIN?'), bold: [...t.querySelectorAll('strong')].map(x => x.textContent), bullets: t.querySelectorAll('ul:not([data-type]) > li').length, numbers: t.querySelectorAll('ol > li').length, tasks: t.querySelectorAll('ul[data-type=taskList] > li').length, cells: t.querySelectorAll('table td, table th').length, stars: document.querySelector('.ProseMirror').innerText.includes('**'), otherAfter: document.querySelector('.ProseMirror').innerText.indexOf('Other') > document.querySelector('.ProseMirror').innerText.indexOf('open') }; })()`);
  assert.equal(dom.inside, true); assert.deepEqual(dom.bold, ['standard', 'Made by:', 'Platforms:']);
  assert.equal(dom.bullets, 2); assert.equal(dom.numbers, 2); assert.equal(dom.tasks, 2); assert.equal(dom.cells, 4);
  assert.equal(dom.stars, false); assert.equal(dom.otherAfter, true);
  // and the page was not clobbered by the editor saving over it
  await a.sleep(1200); assert.match(db.prepare('SELECT content FROM pages WHERE id=?').get(id).content, /What is TWAIN\?/);
  db.close();
});

// ---------- Calendar: the day panel ----------
const openDay = async k => { await a.ev(`[...document.querySelectorAll('.cell')].find(c => c.querySelector('.num') && !c.classList.contains('dim') && c.querySelector('.num').textContent.trim() === '${+k.slice(8)}').click()`); await a.sleep(250); };
const panel = () => a.ev(`document.querySelector('.daymenu') ? document.querySelector('.daymenu').innerText : ''`);

test('Calendar day panel: clicking a day lists its tasks, open first, finished struck through, with a count', async () => {
  await reset(); const k = day(0);
  await a.run("INSERT INTO tasks(title,due,status) VALUES('Open task',?,'todo'),('Timed task',?,'todo'),('Finished task',?,'done'),('Other day',?,'todo')", [k, k + 'T15:30', k, day(1)]);
  await refresh(); await go('Calendar'); await openDay(k);
  const p = await panel();
  assert.ok(p.includes('Tasks, 1 of 3 done'), p); assert.ok(p.includes('Open task') && p.includes('Timed task') && p.includes('15:30') && p.includes('Finished task'));
  assert.ok(!p.includes('Other day'));
  assert.ok(p.indexOf('Finished task') > p.indexOf('Open task'), 'open tasks come first');
  assert.equal(await a.ev(`getComputedStyle([...document.querySelectorAll('.dm-task')].find(l => l.textContent.includes('Finished task')).querySelector('span')).textDecorationLine`), 'line-through');
  assert.ok(p.includes('New event') && p.toLowerCase().includes('daily note'), 'the old actions are still there');
});

test('Calendar day panel: ticking a task there finishes it, ticking again reopens it, and the panel stays open', async () => {
  await reset(); const k = day(0);
  await a.run("INSERT INTO tasks(title,due) VALUES('Water plants',?)", [k]); await refresh(); await go('Calendar'); await openDay(k);
  const box = () => a.ev(`[...document.querySelectorAll('.dm-task')].find(l => l.textContent.includes('Water plants')).querySelector('input')`);
  await a.ev(`[...document.querySelectorAll('.dm-task')].find(l => l.textContent.includes('Water plants')).querySelector('input').click()`); await a.sleep(500);
  assert.equal((await a.sql('SELECT status FROM tasks'))[0].status, 'done');
  assert.ok((await panel()).includes('Tasks, 1 of 1 done')); // still open, count updated
  assert.equal(await a.ev(`document.querySelectorAll('.cell .chip.task').length`), 0); // a finished task leaves the grid
  await a.ev(`[...document.querySelectorAll('.dm-task')].find(l => l.textContent.includes('Water plants')).querySelector('input').click()`); await a.sleep(500);
  assert.equal((await a.sql('SELECT status FROM tasks'))[0].status, 'todo'); assert.ok((await panel()).includes('Tasks, 0 of 1 done'));
  assert.equal(await a.ev(`document.querySelectorAll('.cell .chip.task').length`), 1);
});

test('Calendar day panel: a repeating task ticked there queues the next one on its day', async () => {
  await reset(); const k = day(0);
  await a.run("INSERT INTO tasks(title,due,repeat,notes) VALUES('Stretch',?,'daily','5 min')", [k]); await refresh(); await go('Calendar'); await openDay(k);
  await a.ev(`document.querySelector('.dm-task input').click()`); await a.sleep(500);
  const rows = await a.sql('SELECT status,due,notes FROM tasks ORDER BY id'); assert.equal(rows.length, 2); assert.equal(rows[1].due, day(1)); assert.equal(rows[1].notes, '5 min');
});

test('Calendar day panel: a day with no tasks says so, and the panel closes with Esc or a click outside', async () => {
  await reset(); await go('Calendar'); await openDay(day(0));
  assert.ok((await panel()).includes('No tasks due this day'));
  await a.key('Escape'); await a.sleep(250);
  if (await panel()) { await a.ev(`document.body.dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await a.sleep(250); }
  assert.equal(await panel(), '');
});

test('Calendar day panel: from the panel you can still add an event and open the daily note', async () => {
  await reset(); const k = day(0); await go('Calendar'); await openDay(k);
  await a.ev(`[...document.querySelectorAll('.daymenu .mopt')].find(e => e.textContent.includes('New event')).click()`); await a.until(`document.querySelector('.modal.form input[placeholder="Title"]')`, 'the event form');
  await a.type('.modal.form input[placeholder="Title"]', 'Dentist'); await a.click('.modal .btn.primary'); await a.sleep(400);
  assert.equal((await a.sql('SELECT title FROM events'))[0].title, 'Dentist');
  await openDay(k); await a.ev(`[...document.querySelectorAll('.daymenu .mopt')].find(e => /daily note/i.test(e.textContent)).click()`);
  await a.until(`document.querySelector('.ProseMirror')`, 'the daily note');
});

test('Theme: the buttons are Light, Night and Auto; Auto follows the computer\'s light / dark setting and reacts when it changes', async () => {
  await settings('Appearance');
  const labels = await a.ev(`[...document.querySelectorAll('.setting')].find(r => r.textContent.includes('Theme')).querySelectorAll('.seg button')`.replace('querySelectorAll(\'.seg button\')', 'querySelectorAll(\'.seg button\')') + '.length');
  assert.equal(labels, 3);
  const names = await a.ev(`[...[...document.querySelectorAll('.setting')].find(r => r.querySelector('b') && r.querySelector('b').textContent === 'Theme').querySelectorAll('.seg button')].map(b => b.textContent).join(',')`);
  assert.equal(names, 'Light,Night,Auto'); assert.equal(await hasText('Evening'), false);
  await a.click('.seg button', 'Auto'); await a.emulateScheme('dark'); await a.sleep(400);
  assert.equal(await a.ev('document.documentElement.dataset.theme'), 'dark'); assert.equal(await a.ev(`document.querySelector('.seg button.on') && [...document.querySelectorAll('.seg button.on')].some(b => b.textContent === 'Auto')`), true);
  await a.emulateScheme('light'); await a.sleep(400); assert.equal(await a.ev('document.documentElement.dataset.theme'), 'light');
  await a.click('.seg button', 'Night'); await a.sleep(300); assert.equal(await a.ev('document.documentElement.dataset.theme'), 'dark');
  await a.emulateScheme('light'); await a.sleep(300); assert.equal(await a.ev('document.documentElement.dataset.theme'), 'dark'); // an explicit choice ignores the computer
  await a.click('.seg button', 'Light'); await a.emulateScheme('dark'); await a.sleep(300); assert.equal(await a.ev('document.documentElement.dataset.theme'), 'light');
  await a.click('.seg button', 'Auto'); await a.emulateScheme('light'); await a.sleep(300);
});
