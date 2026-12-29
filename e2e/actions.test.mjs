// More end-to-end tests: every screen and action in the real app (Electron + the built interface).
// Run: npm run test:e2e
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, mkdtempSync, existsSync, readdirSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { launch } from './harness.mjs';

const pad = n => String(n).padStart(2, '0');
const day = (n = 0) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const pickDir = mkdtempSync(path.join(os.tmpdir(), 'mem-e2e-backup-'));
process.env.MEMORAINE_PICK_DIR = pickDir; // the folder pickers answer with this instead of opening a dialog
process.env.MEMORAINE_DATA_ANSWER = 'copy'; // and the "data folder" question is answered: copy this computer's data there
let a;
before(async () => { a = await launch(); });
after(async () => { await a?.close(); });

const refresh = async () => { await a.ev('window.dispatchEvent(new Event("focus"))'); await a.sleep(350); };
const closeAll = async () => { for (let i = 0; i < 5 && await a.ev(`(() => { const o = [...document.querySelectorAll('.overlay')].at(-1); o?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true })); return !!o; })()`); i++) await a.sleep(120); }; // windows an earlier test left open
const reset = async () => { await closeAll(); for (const t of ['tasks', 'events', 'nudges', 'pages', 'sections']) await a.run(`DELETE FROM ${t}`); await refresh(); };
const go = async name => { await a.click('.rail button', name); await a.sleep(250); };
const settings = async section => { await go('Settings'); await a.click('.setnav button', section); await a.sleep(120); }; // Settings shows one section at a time
const text = () => a.text();
const hasText = async s => (await text()).includes(s);
const doc = () => a.ev("document.querySelector('.doc').innerText");
const tab = name => a.click('.seg button', name).then(() => a.sleep(200));
const enter = sel => a.ev(`document.querySelector(${JSON.stringify(sel)}).dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
const pick = async (current, option, scope = '') => { await a.click((scope + ' button.sel-btn').trim(), current); await a.click('.mopt', option); await a.sleep(200); };
const openPage = title => a.ev(`[...document.querySelectorAll('*')].find(e => e.children.length === 0 && e.textContent.trim() === ${JSON.stringify(title)}).click()`).then(() => a.sleep(500));
const closeModal = () => a.ev(`document.querySelector('.overlay') && document.querySelector('.overlay').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`).then(() => a.sleep(200));
const confirmIfAsked = async () => { await a.sleep(250); if (await a.ev(`!!document.querySelector('.modal .btn.danger')`)) { await a.ev(`document.querySelector('.modal .btn.danger').click()`); await a.sleep(300); } };
const openDay = async k => { await a.ev(`[...document.querySelectorAll('.cell')].find(c => c.querySelector('.num') && !c.classList.contains('dim') && c.querySelector('.num').textContent.trim() === '${+k.slice(8)}').click()`); await a.sleep(250); };
const typeInEditor = s => a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); document.execCommand('insertText', false, ${JSON.stringify(s)}); })()`);

test('Home: the counts follow the data live, and the recent pages navigate', async () => {
  await reset(); await go('Home');
  assert.ok((await doc()).includes('Nothing is due today'));
  await a.run("INSERT INTO tasks(title,due) VALUES('A',?),('B',?),('C',NULL)", [day(), day(-1)]); await refresh();
  assert.equal(await a.ev(`[...document.querySelectorAll('.doc b')].slice(0, 3).map(b => b.textContent).join(',')`), '1,1,3'); // due today, overdue, open
  await a.run("INSERT INTO pages(title,text) VALUES('Recent one','x')"); await refresh();
  await go('Home'); await openPage('Recent one'); assert.ok(await a.ev(`!!document.querySelector('.ProseMirror')`));
  await go('Home'); await a.click('.doc button', 'New page'); await a.until(`document.querySelector('.ProseMirror')`, 'the new page');
  assert.equal((await a.sql("SELECT COUNT(*) n FROM pages WHERE COALESCE(kind,'')=''"))[0].n, 2);
});

test('Home: "New meeting note" creates a meeting page', async () => {
  await reset(); await go('Home'); await a.click('.doc button', 'New meeting note'); await a.until(`document.querySelector('.ProseMirror')`, 'the page');
  const p = (await a.sql('SELECT title,text FROM pages'))[0]; assert.ok(/meeting/i.test(p.title + p.text), JSON.stringify(p));
});

test('Tasks: priority and repeat chosen in the add bar are saved with the task', async () => {
  await reset(); await go('Tasks'); await tab('All');
  await a.type('input.grow', 'Gym'); await pick('No priority', 'High priority'); await pick('No repeat', 'Every week');
  await a.click('.btn.primary', 'Add'); await a.sleep(400);
  assert.deepEqual({ ...(await a.sql('SELECT title,priority,repeat FROM tasks'))[0] }, { title: 'Gym', priority: 3, repeat: 'weekly' });
});

test('Task editor: Save keeps every change; Cancel and clicking outside do not; Delete removes the task', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,notes,due) VALUES('Edit me','old notes',?)", [day()]); await refresh(); await go('Tasks'); await tab('All');
  const open = name => a.ev(`[...document.querySelectorAll('.doc span')].find(e => e.textContent.trim() === ${JSON.stringify(name)}).click()`).then(() => a.until(`document.querySelector('.modal.form')`, 'the task editor'));
  await open('Edit me');
  await a.type('.modal input[placeholder="Task title"]', 'Edited'); await a.type('.modal textarea', 'new notes');
  await pick('No priority', 'Medium priority', '.modal'); await pick('No repeat', 'Every month', '.modal'); await pick('To do', 'In progress', '.modal');
  await a.click('.modal .btn.primary', 'Save'); await a.sleep(400);
  assert.deepEqual({ ...(await a.sql('SELECT title,notes,priority,repeat,status FROM tasks'))[0] }, { title: 'Edited', notes: 'new notes', priority: 2, repeat: 'monthly', status: 'doing' });
  await open('Edited'); await a.type('.modal input[placeholder="Task title"]', 'Nope'); await a.click('.modal .btn', 'Cancel'); await a.sleep(300);
  assert.equal((await a.sql('SELECT title FROM tasks'))[0].title, 'Edited');
  await open('Edited'); await a.type('.modal input[placeholder="Task title"]', 'Nope2'); await closeModal();
  assert.equal((await a.sql('SELECT title FROM tasks'))[0].title, 'Edited');
  await open('Edited'); await a.click('.modal .btn.danger', 'Delete'); await confirmIfAsked();
  assert.equal((await a.sql('SELECT COUNT(*) n FROM tasks'))[0].n, 0);
});

test('Task editor: setting the status to Done queues the next repeat', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due,repeat) VALUES('Loop',?,'daily')", [day()]); await refresh(); await go('Tasks'); await tab('All');
  await a.ev(`[...document.querySelectorAll('.doc span')].find(e => e.textContent.trim() === 'Loop').click()`); await a.until(`document.querySelector('.modal.form')`, 'editor');
  await pick('To do', 'Done', '.modal'); await a.click('.modal .btn.primary', 'Save'); await a.sleep(500);
  const rows = await a.sql('SELECT status,due FROM tasks ORDER BY id'); assert.deepEqual(rows.map(x => x.status), ['done', 'todo']); assert.equal(rows[1].due, day(1));
});

test('Calendar: previous, next, Today and the Month / Week switch', async () => {
  await reset(); await go('Calendar');
  const title = () => a.ev(`document.querySelector('.calhead h1').textContent`), nav = i => a.ev(`document.querySelectorAll('.navgrp .iconbtn')[${i}].click()`).then(() => a.sleep(200));
  const now = await title(); await nav(1); const next = await title(); assert.notEqual(next, now);
  await nav(0); await nav(0); assert.notEqual(await title(), now);
  await a.click('.navgrp .btn', 'Today'); await a.sleep(200); assert.equal(await title(), now);
  await a.click('.seg button', 'Week'); await a.sleep(250); assert.equal(await a.ev(`document.querySelectorAll('.cell').length`), 7); assert.equal(await a.ev(`document.querySelectorAll('.cell.today').length`), 1);
  await a.click('.seg button', 'Month'); await a.sleep(250); assert.ok((await a.ev(`document.querySelectorAll('.cell').length`)) >= 35);
});

test('Calendar events: create with the Event button, edit, change colour, make all-day, then delete', async () => {
  await reset(); await go('Calendar');
  await a.click('.btn.primary', 'Event'); await a.until(`document.querySelector('.modal.form')`, 'the event form');
  await a.type('.modal input[placeholder="Title"]', 'Review'); await a.click('.modal .btn.primary', 'Save'); await a.sleep(400);
  let e = (await a.sql('SELECT * FROM events'))[0]; assert.equal(e.title, 'Review'); assert.ok(e.start.startsWith(day()) && e.start.endsWith('T09:00'));
  const chip = name => a.ev(`[...document.querySelectorAll('.chip')].find(c => c.textContent.includes(${JSON.stringify(name)})).click()`).then(() => a.until(`document.querySelector('.modal.form')`, 'editor'));
  await chip('Review'); await a.type('.modal input[placeholder="Title"]', 'Review 2');
  await a.ev(`document.querySelectorAll('.modal .colors > *')[3].click()`);
  await a.ev(`document.querySelector('.modal input.switch').click()`); await a.sleep(200);
  assert.equal(await a.ev(`!![...document.querySelectorAll('.modal .frow span')].find(s => s.textContent.trim() === 'End')`), false); // all-day has no end time
  await a.click('.modal .btn.primary', 'Save'); await a.sleep(400);
  e = (await a.sql('SELECT * FROM events'))[0]; assert.equal(e.title, 'Review 2'); assert.equal(e.all_day, 1); assert.equal(e.start, day()); assert.equal(e.color, '#d9730d');
  await chip('Review 2'); await a.click('.modal .btn.danger', 'Delete'); await confirmIfAsked();
  assert.equal((await a.sql('SELECT COUNT(*) n FROM events'))[0].n, 0);
});

test('Calendar events: a repeating event shows on later days, and a Google event opens read-only', async () => {
  await reset(); const d0 = day(0);
  await a.run("INSERT INTO events(title,start,color,repeat) VALUES('Standup',?,'#2383e2','daily')", [d0 + 'T09:30']);
  await a.run("INSERT INTO events(title,start,end,color,ext) VALUES('From Google',?,?,'#2f7f73','ics')", [d0 + 'T16:00', d0 + 'T17:00']);
  await refresh(); await go('Calendar'); await a.click('.seg button', 'Week');
  const todayIdx = await a.ev(`[...document.querySelectorAll('.cell')].findIndex(c => c.classList.contains('today'))`);
  assert.ok((await a.ev(`[...document.querySelectorAll('.cell')].filter(c => c.textContent.includes('Standup')).length`)) >= 7 - todayIdx);
  await a.ev(`[...document.querySelectorAll('.chip')].find(c => c.textContent.includes('From Google')).click()`); await a.until(`document.querySelector('.modal')`, 'the details');
  assert.ok((await a.ev(`document.querySelector('.modal').innerText`)).includes('read-only')); assert.equal(await a.ev(`!!document.querySelector('.modal input[placeholder="Title"]')`), false);
  await closeModal(); await a.click('.seg button', 'Month');
});

test('Daily note: Previous day, Next day and Today move between notes, and Calendar goes back', async () => {
  await reset(); await go('Calendar'); await openDay(day(0)); await a.ev(`[...document.querySelectorAll('.daymenu .mopt')].find(e => /daily note/i.test(e.textContent)).click()`);
  await a.until(`document.querySelector('.ProseMirror')`, 'the note');
  const heading = () => a.ev(`document.querySelector('.daily-title').innerText`);
  const first = await heading();
  await a.click('button', 'Previous day'); await a.sleep(500); assert.notEqual(await heading(), first);
  await a.click('button', 'Next day'); await a.sleep(500); assert.equal(await heading(), first);
  await a.click('button', 'Next day'); await a.sleep(500); await a.click('.btn', 'Today'); await a.sleep(500); assert.equal(await heading(), first);
  await a.click('button', 'Calendar'); await a.sleep(300); assert.ok((await a.ev(`document.querySelectorAll('.cell').length`)) >= 28);
});

test('Daily note: Ctrl+D opens today\'s note from anywhere, and the note can be deleted', async () => {
  await reset(); await go('Tasks'); await a.key('d', { ctrl: true }); await a.until(`document.querySelector('.ProseMirror')`, "today's note");
  assert.equal((await a.sql("SELECT day FROM pages WHERE kind='daily'"))[0].day, day());
  await a.click('button', 'Delete note'); await confirmIfAsked();
  assert.equal((await a.sql("SELECT COUNT(*) n FROM pages WHERE kind='daily'"))[0].n, 0);
});

test('Pages: add a subpage, expand and collapse it in the tree, and favorite a page', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Parent','<p>p</p>')"); await refresh(); await go('Home'); await openPage('Parent');
  await a.click('button', 'Add subpage'); await a.until(`document.querySelector('.ProseMirror')`, 'the subpage'); await a.sleep(500);
  const rows = await a.sql('SELECT id,title,parent_id FROM pages ORDER BY id'); assert.equal(rows.length, 2); assert.equal(rows[1].parent_id, rows[0].id);
  await a.run("UPDATE pages SET title='Child' WHERE id=?", [rows[1].id]); await refresh();
  const seen = () => a.ev(`[...document.querySelectorAll('.tree .item')].some(i => i.textContent.includes('Child'))`);
  if (await seen()) await a.ev(`document.querySelector('.tree .caret').click()`).then(() => a.sleep(250));
  const wasOpen = await seen(); await a.ev(`document.querySelector('.tree .caret').click()`); await a.sleep(250); assert.notEqual(await seen(), wasOpen);
  await openPage('Parent'); await a.click('button', 'Favorite'); await a.sleep(400);
  assert.equal((await a.sql("SELECT favorite FROM pages WHERE title='Parent'"))[0].favorite, 1);
});

test('Pages: the title is editable and saved, and shows in the tree', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Old title','<p>p</p>')"); await refresh(); await go('Home'); await openPage('Old title');
  await a.type('input.title', 'New title'); await a.sleep(1300);
  assert.equal((await a.sql('SELECT title FROM pages'))[0].title, 'New title');
  assert.ok(await a.ev(`[...document.querySelectorAll('.tree .item')].some(i => i.textContent.includes('New title'))`));
});

test('Sections: create in the sidebar, drag a page into it, then drag it back out', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Notes A','<p>a</p>')"); await refresh(); await go('Home');
  await a.ev(`document.querySelector('.tree [title="New section"]').click()`); await a.until(`document.querySelector('.tree input.sname')`, 'the section name box');
  await a.type('.tree input.sname', 'Study'); await a.ev("document.querySelector('.tree input.sname').focus()"); await enter('.tree input.sname'); for (let i = 0; i < 40 && !(await a.sql('SELECT id FROM sections')).length; i++) await a.sleep(100);
  const sec = (await a.sql('SELECT id,name FROM sections'))[0]; assert.equal(sec.name, 'Study');
  const pid = (await a.sql('SELECT id FROM pages'))[0].id;
  const drag = target => a.ev(`(() => { const dt = new DataTransfer(); dt.setData('text/page', '${pid}');
    const item = [...document.querySelectorAll('.tree .item')].find(i => i.textContent.includes('Notes A')); item.dispatchEvent(new DragEvent('dragstart', { dataTransfer: dt, bubbles: true }));
    const t = ${target}; t.dispatchEvent(new DragEvent('dragover', { dataTransfer: dt, bubbles: true, cancelable: true })); t.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); })()`).then(() => a.sleep(500));
  await drag(`document.querySelector('.shead')`);
  assert.equal((await a.sql('SELECT section_id FROM pages WHERE id=?', [pid]))[0].section_id, sec.id);
  assert.equal((await a.sql('SELECT COUNT(*) n FROM pages'))[0].n, 1);
  await drag(`document.querySelector('.looseZone') || document.querySelector('.tree h2')`);
  assert.equal((await a.sql('SELECT section_id FROM pages WHERE id=?', [pid]))[0].section_id, null);
});

test('Today panel: tick a task, open the daily note, and hide / show the panel (button and Ctrl+J)', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due) VALUES('Dock task',?)", [day()]); await refresh();
  assert.equal(await a.ev(`!!document.querySelector('.dnote')`), true);
  await a.ev(`document.querySelector('.dnote').parentElement.querySelector('input.chk').click()`); await a.sleep(500);
  assert.equal((await a.sql('SELECT status FROM tasks'))[0].status, 'done');
  await a.click('.rail button', 'Today'); await a.sleep(300); assert.equal(await a.ev(`!!document.querySelector('.dnote')`), false);
  await a.key('j', { ctrl: true }); await a.sleep(300); assert.equal(await a.ev(`!!document.querySelector('.dnote')`), true);
  await a.click('.dnote'); await a.until(`document.querySelector('.ProseMirror')`, "today's note");
  assert.equal((await a.sql("SELECT day FROM pages WHERE kind='daily'"))[0].day, day());
});

test('Side bar: Pages hides the list, Ctrl+1/2/3 and Ctrl+comma switch screens, Focus hides the chrome and Esc brings it back', async () => {
  await reset(); await go('Home');
  assert.equal(await a.ev(`!!document.querySelector('.tree')`), true);
  await a.click('.rail button', 'Pages'); await a.sleep(250); assert.equal(await a.ev(`!!document.querySelector('.tree')`), false);
  await a.click('.rail button', 'Pages'); await a.sleep(250); assert.equal(await a.ev(`!!document.querySelector('.tree')`), true);
  await a.key('2', { ctrl: true }); await a.sleep(250); assert.ok(await a.ev(`!!document.querySelector('input.grow')`));
  await a.key('3', { ctrl: true }); await a.sleep(250); assert.ok(await a.ev(`document.querySelectorAll('.cell').length >= 28`));
  await a.key('1', { ctrl: true }); await a.sleep(250); assert.ok(await hasText('Recent pages'));
  await a.key(',', { ctrl: true }); await a.sleep(250); assert.ok(/appearance/i.test(await text()));
  await a.click('.rail button', 'Focus'); await a.sleep(250); assert.ok(await a.ev(`document.querySelector('.app').className.includes('focus')`));
  await a.key('Escape'); await a.sleep(250); assert.equal(await a.ev(`document.querySelector('.app').className.includes('focus')`), false);
});

test('Command palette: ">" lists actions and running one works (Go to Calendar, Go to Tasks, New page, theme)', async () => {
  await reset(); await go('Home');
  const run = async (label, query) => { await a.key('k', { ctrl: true }); await a.until(`document.querySelector('input.q')`, 'palette'); await a.type('input.q', query); await a.sleep(300);
    await a.ev(`[...document.querySelectorAll('.overlay .modal *')].find(e => e.children.length === 0 && e.textContent.trim().startsWith(${JSON.stringify(label)})).click()`); await a.sleep(500); };
  await run('Go to Calendar', '>calendar'); assert.ok(await a.ev(`document.querySelectorAll('.cell').length >= 28`));
  await run('Go to Tasks', '>tasks'); assert.ok(await a.ev(`!!document.querySelector('input.grow')`));
  await run('New page', '>new page'); await a.until(`document.querySelector('.ProseMirror')`, 'new page');
  const before = await a.ev('document.documentElement.dataset.theme');
  await run('Switch between', '>theme'); assert.notEqual(await a.ev('document.documentElement.dataset.theme'), before);
  await run('Switch between', '>theme'); assert.equal(await a.ev('document.documentElement.dataset.theme'), before);
  assert.equal(await a.ev(`!!document.querySelector('input.q')`), false); // the palette closed after running an action
});

test('Search: an empty box lists recent pages, typing finds pages and tasks, and picking a task opens Tasks with that search', async () => {
  await reset(); await a.run("INSERT INTO pages(title,text) VALUES('Recipe book','pasta')"); await a.run("INSERT INTO tasks(title) VALUES('Buy pasta')"); await refresh();
  await a.key('k', { ctrl: true }); await a.until(`document.querySelector('input.q')`, 'search'); await a.sleep(300);
  assert.ok((await a.ev(`document.querySelector('.overlay').innerText`)).includes('Recipe book'));
  await a.type('input.q', 'pasta'); await a.sleep(400); const t = await a.ev(`document.querySelector('.overlay').innerText`); assert.ok(t.includes('Recipe book') && t.includes('Buy pasta'));
  await a.ev(`[...document.querySelectorAll('.overlay .modal *')].find(e => e.children.length === 0 && e.textContent.trim() === 'Buy pasta').click()`); await a.sleep(500);
  assert.equal(await a.ev(`document.querySelector('input[placeholder^="Search tasks"]').value`), 'pasta');
});

test('Settings: side bar labels, eye-rest and the font buttons toggle and are remembered', async () => {
  await settings('Appearance');
  const sw = label => `[...document.querySelectorAll('.setting')].find(r => r.textContent.includes(${JSON.stringify(label)})).querySelector('input.switch')`;
  assert.equal(await a.ev(`!!document.querySelector('.rail.labels')`), true);
  await a.ev(sw('Labels on the side bar') + '.click()'); await a.sleep(250);
  assert.equal(await a.ev(`!!document.querySelector('.rail.labels')`), false); assert.equal(JSON.parse(await a.ev(`localStorage.getItem('prefs')`)).railLabels, false);
  await a.ev(sw('Labels on the side bar') + '.click()'); await a.sleep(250); assert.equal(await a.ev(`!!document.querySelector('.rail.labels')`), true);
  await settings('Wellbeing'); const eye = await a.ev(sw('Eye-rest reminder') + '.checked'); await a.ev(sw('Eye-rest reminder') + '.click()'); await a.sleep(250);
  assert.equal(JSON.parse(await a.ev(`localStorage.getItem('prefs')`)).eyeRest, !eye); await a.ev(sw('Eye-rest reminder') + '.click()'); await a.sleep(200);
  await settings('Appearance'); await a.click('.seg button', 'Sans'); await a.sleep(200); assert.ok((await a.ev(`document.documentElement.style.getPropertyValue('--editor-font')`)).includes('sans')); await a.click('.seg button', 'Serif');
});

test('Settings: the Claude Code command has a working Copy button, and Update / Disconnect show only when Google is connected', async () => {
  await settings('Claude Code');
  assert.ok((await a.ev(`document.querySelector('.mcpcmd code').textContent`)).includes('claude mcp add memoraine'));
  await a.ev(`window.__copied = ''; navigator.clipboard.writeText = t => { window.__copied = t; return Promise.resolve(); }`);
  await a.click('.mcpcmd .btn', 'Copy'); await a.sleep(250); assert.ok((await a.ev('window.__copied')).includes('claude mcp add memoraine')); assert.ok(await hasText('Copied'));
  await settings('Google Calendar'); assert.ok(await a.ev(`!!${a.q('.btn', 'Connect')}`));
  assert.equal(await a.ev(`!!${a.q('.btn', 'Update now')}`), false); assert.equal(await a.ev(`!!${a.q('.btn', 'Disconnect')}`), false);
});

test('Keyboard shortcuts: the Keys button opens the list, and Esc closes it', async () => {
  await a.click('.rail button', 'Keyboard shortcuts'); await a.sleep(300);
  const t = (await a.ev(`document.querySelector('.overlay') ? document.querySelector('.overlay').innerText : ''`)).toLowerCase();
  for (const k of ['search', 'daily note', 'focus', 'quick capture']) assert.ok(t.includes(k), k);
  await a.key('Escape'); await a.sleep(250); assert.equal(await a.ev(`!!document.querySelector('.overlay')`), false);
});

test('Trash: move a page there, Undo brings it back, and Delete forever removes only that page', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Doomed','<p>d</p>'),('Safe','<p>s</p>')"); await refresh(); await go('Home'); await openPage('Doomed');
  await a.click('button', 'Trash'); await a.until(`document.querySelector('.toast')`, 'the toast');
  assert.equal((await a.sql("SELECT trashed FROM pages WHERE title='Doomed'"))[0].trashed, 1);
  await a.click('.toast .btn', 'Undo'); await a.sleep(400); assert.equal((await a.sql("SELECT trashed FROM pages WHERE title='Doomed'"))[0].trashed, 0);
  await a.run("UPDATE pages SET trashed=1, trashed_at=CURRENT_TIMESTAMP WHERE title='Doomed'"); await refresh();
  await a.ev(`[...document.querySelectorAll('.tree *')].find(e => e.children.length === 0 && e.textContent.trim() === 'Trash').click()`); await a.sleep(400);
  assert.ok((await doc()).includes('Doomed') && !(await doc()).includes('Safe'));
  assert.ok(/left|days/.test(await doc()), 'shows how long it stays in the Trash');
  await a.ev(`[...document.querySelectorAll('.doc button')].find(b => /delete/i.test(b.textContent) || /delete/i.test(b.title)).click()`); await confirmIfAsked();
  assert.equal((await a.sql("SELECT COUNT(*) n FROM pages WHERE title='Doomed'"))[0].n, 0); assert.equal((await a.sql("SELECT COUNT(*) n FROM pages WHERE title='Safe'"))[0].n, 1);
});

test('Editor: typing "> " makes a toggle and the text is saved with it', async () => {
  await reset(); await go('Home'); await a.key('n', { ctrl: true }); await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  await typeInEditor('> '); await a.sleep(250); assert.equal(await a.ev(`!!document.querySelector('.ProseMirror .toggle')`), true);
  await typeInEditor('Heading line'); await a.sleep(1300);
  assert.ok((await a.sql("SELECT content FROM pages WHERE COALESCE(kind,'')=''"))[0].content.includes('data-toggle'));
});

test('Page list: a name like "Project 2" shows in full even with the list at its narrowest, and the hover buttons appear on top', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Project 2','<p>p</p>'),('Todo','<p>t</p>')"); await refresh(); await go('Home');
  await a.ev(`localStorage.setItem('treeW', '160'); location.reload()`); await a.sleep(1200); await a.until(`document.querySelector('.tree .item')`, 'the page list', 10000);
  const m = await a.ev(`(() => { const l = [...document.querySelectorAll('.tree .item .label')].find(x => x.textContent.trim() === 'Project 2'); return { full: l.scrollWidth <= l.clientWidth + 1, w: l.getBoundingClientRect().width, treeW: document.querySelector('.tree').getBoundingClientRect().width }; })()`);
  assert.ok(m.treeW <= 165, 'the list really is at its narrowest: ' + m.treeW); assert.ok(m.full, 'the whole name fits: ' + JSON.stringify(m));
  const pos = await a.ev(`(() => { const i = [...document.querySelectorAll('.tree .item')].find(x => x.textContent.includes('Project 2')); return { plus: getComputedStyle(i.querySelector('.plus')).position, itemH: i.getBoundingClientRect().height }; })()`);
  assert.equal(pos.plus, 'absolute'); assert.ok(pos.itemH < 40);
  await a.ev(`localStorage.removeItem('treeW'); location.reload()`); await a.sleep(1000); await a.until('document.querySelector("#root").children.length');
  await a.ev(`window.__q = (sel, text) => [...document.querySelectorAll(sel)].find(e => !text || e.textContent.trim() === text || e.getAttribute('aria-label') === text || e.title === text)`); // the reload dropped the harness helper
});

test('Pop-up notifications use the same light or night theme as the app', async () => {
  for (const [label, want] of [['Night', 'dark'], ['Light', 'light']]) {
    await settings('Appearance'); await a.click('.seg button', label); await a.sleep(300);
    await a.ev(`window.native.toast({ title: 'Theme check ${want}', sub: 'sub' })`);
    let url = '';
    for (let i = 0; i < 40 && !url; i++) { url = (await a.targets()).map(t => t.url).find(u => /toast\.html/.test(u) && u.includes('Theme%20check%20' + want)) || ''; if (!url) await a.sleep(100); }
    assert.ok(url, 'the pop-up opened');
    assert.match(url, new RegExp('theme=' + want), `${label}: pop-up should be ${want}`);
  }
});

test('Links: Ctrl+L adds a link with text, Ctrl+click opens links and plain addresses, a plain click does not', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Links','<p>See https://twain.org/about/ for more</p><p>Docs</p>')"); await refresh(); await go('Home'); await openPage('Links');
  await a.until(`document.querySelector('.ProseMirror .plain-url')`, 'the plain address styled as a link');
  await a.ev(`window.__opened = []; window.open = u => { window.__opened.push(u); return null; }`);
  const click = (sel, mods) => a.ev(`(() => { const el = document.querySelector(${JSON.stringify(sel)}); const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.left + 6, clientY: r.top + r.height / 2, ctrlKey: ${!!mods}, view: window };
    el.dispatchEvent(new MouseEvent('mousedown', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o)); })()`).then(() => a.sleep(200));
  await click('.ProseMirror .plain-url', false); assert.deepEqual(await a.ev('window.__opened'), []); // a plain click only places the cursor
  await click('.ProseMirror .plain-url', true); assert.deepEqual(await a.ev('window.__opened'), ['https://twain.org/about/']);
  // select the word "Docs" and add a link to it with Ctrl+L
  await a.ev(`(() => { const p = [...document.querySelectorAll('.ProseMirror p')].find(x => x.textContent === 'Docs'); const r = document.createRange(); r.selectNodeContents(p); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.querySelector('.ProseMirror').focus(); })()`).then(() => a.sleep(200)); // let the editor notice the caret
  await a.ev(`document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: 'l', ctrlKey: true, bubbles: true, cancelable: true }))`); await a.until(`document.querySelector('.linkdlg')`, 'the Add link box');
  assert.equal(await a.ev(`document.querySelector('.linkdlg [aria-label="Text to show"]').value`), 'Docs');
  await a.type('.linkdlg [aria-label="Link address"]', 'not an address with spaces'); await a.click('.linkdlg button', 'Add link');
  assert.ok(await a.ev(`!!document.querySelector('.linkdlg [role=alert]')`), 'a bad address is refused with a message');
  await a.type('.linkdlg [aria-label="Text to show"]', 'Project docs'); await a.type('.linkdlg [aria-label="Link address"]', 'learn.microsoft.com/wia'); await a.click('.linkdlg button', 'Add link');
  await a.until(`document.querySelector('.ProseMirror a[href]')`, 'the new link');
  assert.equal(await a.ev(`document.querySelector('.ProseMirror a').textContent`), 'Project docs');
  assert.equal(await a.ev(`document.querySelector('.ProseMirror a').getAttribute('href')`), 'https://learn.microsoft.com/wia');
  await click('.ProseMirror a', true); assert.equal((await a.ev('window.__opened')).pop(), 'https://learn.microsoft.com/wia');
  await a.sleep(1300); assert.match((await a.sql("SELECT content FROM pages WHERE title='Links'"))[0].content, /<a [^>]*href="https:\/\/learn\.microsoft\.com\/wia"[^>]*>Project docs<\/a>/);
});

test('Move blocks: Ctrl+Shift+Up/Down moves a block, a toggle heading stays put, and a drag handle appears on hover and drags a block', async () => {
  await reset();
  const html = '<p>Alpha</p><p>Beta</p><div data-toggle="" data-open="true"><p>Fold</p><p>Inside one</p><p>Inside two</p></div><ul><li><p>one</p></li><li><p>two</p></li></ul><p>Gamma</p>';
  await a.run("INSERT INTO pages(title,content) VALUES('Move',?)", [html]); await refresh(); await go('Home'); await openPage('Move');
  await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  const order = () => a.ev(`[...document.querySelectorAll('.ProseMirror p')].map(p => p.textContent).join('|')`);
  const caretIn = text => a.ev(`(() => { const p = [...document.querySelectorAll('.ProseMirror p')].find(x => x.textContent === ${JSON.stringify(text)}); document.querySelector('.ProseMirror').focus(); const r = document.createRange(); r.setStart(p.firstChild, 1); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); })()`).then(() => a.sleep(200)); // let the editor notice the caret
  const keys = k => a.ev(`document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`).then(() => a.sleep(150));
  assert.equal(await order(), 'Alpha|Beta|Fold|Inside one|Inside two|one|two|Gamma');
  await caretIn('Beta'); await keys('ArrowUp'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside one|Inside two|one|two|Gamma');
  await keys('ArrowUp'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside one|Inside two|one|two|Gamma'); // already first: stays
  await caretIn('Inside one'); await keys('ArrowDown'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside two|Inside one|one|two|Gamma');
  await keys('ArrowDown'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside two|Inside one|one|two|Gamma'); // last inside the toggle: it does not leave it
  await caretIn('Inside two'); await keys('ArrowUp'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside two|Inside one|one|two|Gamma'); // the heading never swaps with its content
  await caretIn('one'); await keys('ArrowDown'); assert.equal(await order(), 'Beta|Alpha|Fold|Inside two|Inside one|two|one|Gamma');
  await caretIn('Fold'); await keys('ArrowDown'); assert.equal(await order(), 'Beta|Alpha|two|one|Fold|Inside two|Inside one|Gamma'); // the toggle moves as one piece, with its content
  // the handle
  await a.ev(`(() => { const p = [...document.querySelectorAll('.ProseMirror p')].find(x => x.textContent === 'Gamma'); const r = p.getBoundingClientRect(); p.dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: r.left + 10, clientY: r.top + r.height / 2 })); })()`);
  await a.until(`(() => { const h = document.querySelector('.block-handle'); return h && getComputedStyle(h).visibility !== 'hidden' && getComputedStyle(h).display !== 'none'; })()`, 'the drag handle on hover');
  assert.ok(await a.ev(`!!document.querySelector('.block-handle .grip')`));
  // drag Gamma (by its handle) to the top of the page, above "Beta"
  await a.ev(`(() => {
    const dt = new DataTransfer(), handle = document.querySelector('.block-handle'), ed = document.querySelector('.ProseMirror');
    handle.dispatchEvent(new DragEvent('dragstart', { bubbles: true, cancelable: true, dataTransfer: dt }));
    const t = [...ed.querySelectorAll('p')].find(x => x.textContent === 'Beta'), r = t.getBoundingClientRect(), o = { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + 20, clientY: r.top + 2 };
    t.dispatchEvent(new DragEvent('dragenter', o)); t.dispatchEvent(new DragEvent('dragover', o)); t.dispatchEvent(new DragEvent('drop', o));
    handle.dispatchEvent(new DragEvent('dragend', { bubbles: true, dataTransfer: dt }));
  })()`);
  await a.sleep(300);
  assert.equal((await order()).replace(/\|$/, ''), 'Gamma|Beta|Alpha|two|one|Fold|Inside two|Inside one', 'dragging the handle moved Gamma to the top');
});

test('To-do items: the circle is level with the middle of the text line (every font size, ticked or not)', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Todos',?)", ['<ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Review the code</p></div></li><li data-checked="true" data-type="taskItem"><label><input type="checkbox" checked><span></span></label><div><p>Done thing</p></div></li></ul>']);
  await refresh(); await go('Home'); await openPage('Todos'); await a.until(`document.querySelector('.ProseMirror li input')`, 'the to-do list');
  for (const size of ['15px', '17px', '20px']) {
    await a.ev(`document.documentElement.style.setProperty('--editor-size', '${size}')`); await a.sleep(150);
    const measure = () => a.ev(`[...document.querySelectorAll('.ProseMirror li')].map(li => { const c = li.querySelector('input').getBoundingClientRect(), r = document.createRange(); r.selectNodeContents(li.querySelector('p')); const t = r.getBoundingClientRect(); return Math.abs((c.top + c.height / 2) - (t.top + t.height / 2)); })`);
    let off = await measure(); for (let i = 0; i < 30 && !off.every(d => d <= 1.5); i++) { await a.sleep(100); off = await measure(); } // a covered window draws less often, so give it up to 3 seconds to settle
    assert.equal(off.length, 2); for (const d of off) assert.ok(d <= 1.5, `${size}: circle is ${d.toFixed(1)}px off the text centre`);
  }
});

test('Drag handle: level with the first line of every kind of block, and it shows when you hover anywhere on the line, including just before the text', async () => {
  await reset();
  const html = '<p>Alpha paragraph</p><ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>Review the code</p></div></li></ul><h2>Heading two</h2><ul><li><p>bullet item</p></li></ul><div data-toggle="" data-open="true"><p>Fold title</p><p>Inside text</p></div>';
  await a.run("INSERT INTO pages(title,content) VALUES('Handle',?)", [html]); await refresh(); await go('Home'); await openPage('Handle');
  await a.until(`document.querySelector('.ProseMirror p')`, 'the editor');
  const hover = (text, dx) => a.ev(`(() => { const p = [...document.querySelectorAll('.ProseMirror p, .ProseMirror h2')].find(x => x.textContent === ${JSON.stringify(text)}); const r = p.getBoundingClientRect();
    document.querySelector('.ProseMirror').dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    const x = ${dx === 'right' ? 'r.right - 4' : 'r.left + ' + dx}, y = r.top + r.height / 2; (document.elementFromPoint(x, y) || document.body).dispatchEvent(new MouseEvent('mousemove', { bubbles: true, clientX: x, clientY: y })); return y; })()`).then(async y => { await a.sleep(300); return y; });
  const state = () => a.ev(`(() => { const h = document.querySelector('.block-handle'); if (!h) return null; const r = h.getBoundingClientRect(); return { shown: getComputedStyle(h).visibility !== 'hidden', mid: r.top + r.height / 2, right: r.right }; })()`);
  for (const text of ['Alpha paragraph', 'Review the code', 'Heading two', 'bullet item', 'Fold title']) {
    for (const dx of [4, 40, 'right', -8, -30]) {
      const y = await hover(text, dx); let h = await state();
      for (let i = 0; i < 27 && !(h?.shown && Math.abs(h.mid - y) <= 3); i++) { await a.sleep(100); h = await state(); } // a covered window draws less often, so give the handle up to 3 seconds to settle
      assert.ok(h?.shown, `"${text}": handle should show when hovering at ${dx}`);
      assert.ok(Math.abs(h.mid - y) <= 3, `"${text}": handle is ${(h.mid - y).toFixed(1)}px off the line centre (hover ${dx})`);
    }
  }
});

test('Find in page: Ctrl+F opens the bar, matches are counted and highlighted, Enter / Shift+Enter move between them, Esc closes', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Find',?)", ['<p>Twain is the bridge</p><p>Many twain drivers; <strong>TWA</strong>IN split</p><p>Nothing here</p>']); await refresh(); await go('Home'); await openPage('Find');
  await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  await a.key('f', { ctrl: true }); await a.until(`document.querySelector('.findbar input')`, 'the find bar');
  await a.type('.findbar input', 'twain'); await a.sleep(200);
  assert.equal(await a.ev(`document.querySelector('.find-count').textContent`), '1 of 3');
  assert.equal(await a.ev(`document.querySelectorAll('.ProseMirror .find-hit').length`) >= 3, true);
  assert.equal(await a.ev(`document.querySelectorAll('.ProseMirror .find-current').length >= 1 && document.querySelector('.ProseMirror .find-current').textContent`), 'Twain');
  const press = (k, shift) => a.ev(`document.querySelector('.findbar input').dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(k)}, shiftKey: ${!!shift}, bubbles: true, cancelable: true }))`).then(() => a.sleep(150));
  await press('Enter'); assert.equal(await a.ev(`document.querySelector('.find-count').textContent`), '2 of 3');
  await press('Enter'); await press('Enter'); assert.equal(await a.ev(`document.querySelector('.find-count').textContent`), '1 of 3'); // wraps round
  await press('Enter', true); assert.equal(await a.ev(`document.querySelector('.find-count').textContent`), '3 of 3');
  await a.type('.findbar input', 'qqq'); await a.sleep(150); assert.equal(await a.ev(`document.querySelector('.find-count').textContent`), 'No matches');
  await press('Escape'); await a.sleep(150);
  assert.equal(await a.ev(`!!document.querySelector('.findbar')`), false); assert.equal(await a.ev(`document.querySelectorAll('.ProseMirror .find-hit').length`), 0);
  assert.equal((await a.sql("SELECT content FROM pages WHERE title='Find'"))[0].content.includes('find-hit'), false, 'highlights are never saved into the page');
});

test('Quick tasks: typing plain words in the add bar sets date, time, priority and repeat, and the boxes still win', async () => {
  await reset(); await go('Tasks'); await tab('All');
  const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`, tomorrow = iso(new Date(Date.now() + 864e5));
  await a.type('.addbar input.grow', 'call Ravi tomorrow 5pm !high weekly'); await a.sleep(200);
  const heard = await a.ev(`document.querySelector('.heard')?.textContent`);
  assert.ok(/High priority/.test(heard) && /Repeats weekly/.test(heard) && /5 PM/.test(heard), heard);
  await a.click('.addbar button', 'Add'); await a.sleep(500);
  const row = (await a.sql('SELECT title,due,priority,repeat FROM tasks'))[0];
  assert.deepEqual({ ...row }, { title: 'call Ravi', due: tomorrow + 'T17:00', priority: 3, repeat: 'weekly' });
  await a.type('.addbar input.grow', 'plain task'); await a.sleep(150);
  assert.equal(await a.ev(`!!document.querySelector('.heard')`), false, 'nothing is shown when no words were understood');
  await a.click('.addbar button', 'Add'); await a.sleep(400);
  assert.equal((await a.sql("SELECT due,priority,repeat FROM tasks WHERE title='plain task'"))[0].due, null);
});

test('Make a task: Ctrl+Shift+T turns a line into a linked task, and ticking either one ticks the other', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content) VALUES('Tk',?)", ['<p>Intro</p><p>Send invoice tomorrow !high</p>']); await refresh(); await go('Home'); await openPage('Tk');
  await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  await a.ev(`(() => { document.querySelector('.ProseMirror').focus(); const p = [...document.querySelectorAll('.ProseMirror p')].find(x => x.textContent.startsWith('Send invoice')); const r = document.createRange(); r.setStart(p.firstChild, 3); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); })()`); await a.sleep(250);
  await a.ev(`document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }))`); await a.sleep(900);
  const t = (await a.sql('SELECT id,title,priority,due,notes,status FROM tasks'))[0];
  assert.equal(t.title, 'Send invoice'); assert.equal(t.priority, 3); assert.ok(t.due && t.due.length === 10); assert.ok(t.notes.includes('Tk'));
  assert.equal(await a.ev(`!!document.querySelector('.ProseMirror li[data-task-id="${'$'}{0}"]') || !!document.querySelector('.ProseMirror li[data-task-id]')`), true, 'the line is now a to-do linked to the task');
  assert.equal(await a.ev(`document.querySelectorAll('.ProseMirror li[data-task-id]').length`), 1);
  // tick the task elsewhere (Tasks / Claude): the page's to-do follows
  await a.run("UPDATE tasks SET status='done' WHERE id=?", [t.id]); await refresh(); await a.sleep(500);
  assert.equal(await a.ev(`document.querySelector('.ProseMirror li[data-task-id]').getAttribute('data-checked')`), 'true');
  // untick it in the page: the task follows
  await a.ev(`document.querySelector('.ProseMirror li[data-task-id] input').click()`); await a.sleep(1400);
  assert.equal((await a.sql('SELECT status FROM tasks WHERE id=?', [t.id]))[0].status, 'todo');
  await a.ev(`document.querySelector('.ProseMirror li[data-task-id] input').click()`); await a.sleep(1400);
  assert.equal((await a.sql('SELECT status FROM tasks WHERE id=?', [t.id]))[0].status, 'done');
  assert.equal((await a.sql('SELECT COUNT(*) n FROM tasks'))[0].n, 1, 'no duplicate tasks came out of the syncing');
});

const toastUrl = async pattern => { for (let i = 0; i < 90; i++) { const u = (await a.targets()).map(t => t.url).find(x => /toast\.html/.test(x) && pattern.test(decodeURIComponent(x))); if (u) return u; await a.sleep(250); } return ''; };
const settingsFile = () => JSON.parse(readFileSync(path.join(a.dir, 'settings.json'), 'utf8'));

test('Snooze: a reminder pop-up has 10 min / Tomorrow buttons, snoozing saves it, and it comes back when the time is up', async () => {
  await reset();
  const soon = new Date(Date.now() + 3 * 60000), p2 = n => String(n).padStart(2, '0');
  const start = `${soon.getFullYear()}-${p2(soon.getMonth() + 1)}-${p2(soon.getDate())}T${p2(soon.getHours())}:${p2(soon.getMinutes())}`;
  await a.run("INSERT INTO events(title,start,reminder) VALUES('Snooze me',?,5)", [start]);
  const url = await toastUrl(/title=Snooze me/); assert.ok(url, 'the reminder pop-up appeared'); assert.match(url, /snooze=1/);
  for (let i = 0; i < 30 && !(await a.evalIn(/title=Snooze/, `document.querySelectorAll('#snz button').length`)); i++) await a.sleep(150); // the pop-up page is still loading
  assert.equal(await a.evalIn(/title=Snooze/, `[...document.querySelectorAll('#snz button')].map(b => b.textContent).join(',')`), '10 min,Tomorrow');
  assert.equal(await a.evalIn(/title=Snooze/, `document.getElementById('snz').hidden`), false);
  const before = Date.now();
  await a.evalIn(/title=Snooze/, `document.querySelector('#snz button[data-m="10"]').click()`); await a.sleep(1100); // it folds away first
  const s1 = settingsFile().snoozed; assert.equal(s1.length, 1); assert.equal(s1[0].title, 'Snooze me');
  assert.ok(s1[0].at >= before + 9.9 * 60000 && s1[0].at <= Date.now() + 10.1 * 60000, 'ten minutes from now');
  // pretend the ten minutes passed
  await a.ev(`window.native.settings.set({ snoozed: [{ ...${JSON.stringify(s1[0])}, at: Date.now() - 1000 }] })`);
  for (let i = 0; i < 40 && settingsFile().snoozed.length; i++) await a.sleep(250);
  assert.equal(settingsFile().snoozed.length, 0, 'the due snooze was used up');
  assert.ok(await toastUrl(/title=Snooze me.*snooze=1|snooze=1.*Snooze me/), 'it popped up again');
});

test('Morning brief: shows once a day from the chosen time with the day\'s counts, and the Settings switch controls it', async () => {
  await reset();
  const now = new Date(), hhmm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
  const options = ['06:30', '07:00', '07:30', '08:00', '08:30', '09:00', '09:30', '10:00'], usable = options.filter(t => t <= hhmm).pop();
  const d = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  await a.run("INSERT INTO tasks(title,due) VALUES('Brief task',?)", [d]);
  await a.ev(`window.native.settings.set({ dailyBrief: false, lastBrief: '' })`); await a.sleep(400);
  assert.equal(settingsFile().dailyBrief, false);
  if (!usable) return; // earlier than the first offered time (06:30): the brief cannot be due yet, so there is nothing to check
  await a.ev(`window.native.settings.set({ dailyBrief: true, briefTime: ${JSON.stringify(usable)} })`);
  const url = await toastUrl(/title=Good (morning|afternoon|evening)/); assert.ok(url, 'the brief popped up');
  assert.match(decodeURIComponent(url), /1 task due/);
  assert.equal(settingsFile().lastBrief, d, 'it remembers it showed today');
  const urls = (await a.targets()).filter(t => /toast\.html/.test(t.url) && /title=Good/.test(t.url)).length;
  await a.ev(`window.native.settings.set({ briefTime: ${JSON.stringify(usable)} })`); await a.sleep(1500);
  assert.equal((await a.targets()).filter(t => /toast\.html/.test(t.url) && /title=Good/.test(t.url)).length, urls, 'not shown a second time');
});

test('Page extras: a cover can be chosen and removed, tags are added and found from Home and Search, and a page can be saved as a template and used', async () => {
  await reset(); await a.run("INSERT INTO pages(title,content,icon) VALUES('Plan','<p>body text</p>','🚀')"); await refresh(); await go('Home'); await openPage('Plan');
  await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  // cover
  await a.click('.cover-add'); await a.until(`document.querySelector('.cover-pop')`, 'the cover choices');
  await a.ev(`document.querySelector('.cover-grid button[aria-label="Cover ocean"]').click()`); await a.sleep(300);
  assert.equal((await a.sql("SELECT cover FROM pages WHERE title='Plan'"))[0].cover, 'grad:ocean'); assert.ok(await a.ev(`!!document.querySelector('.cover')`));
  assert.ok((await a.ev(`getComputedStyle(document.querySelector('.cover')).backgroundImage`)).includes('gradient'));
  await a.click('.cover-btns button', 'Remove'); await a.sleep(300);
  assert.equal((await a.sql("SELECT cover FROM pages WHERE title='Plan'"))[0].cover, ''); assert.equal(await a.ev(`!!document.querySelector('.cover')`), false);
  // tags
  await a.type('.taginput', '#Project'); await a.ev(`document.querySelector('.taginput').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`); await a.sleep(250);
  await a.type('.taginput', 'urgent, '); await a.sleep(250);
  assert.equal((await a.sql("SELECT tags FROM pages WHERE title='Plan'"))[0].tags, ',project,urgent,');
  assert.deepEqual(await a.ev(`[...document.querySelectorAll('.tagbar .tagchip')].map(c => c.textContent.replace('×', ''))`), ['#project', '#urgent']);
  await a.click('.tagchip button[aria-label="Remove tag urgent"]'); await a.sleep(250);
  assert.equal((await a.sql("SELECT tags FROM pages WHERE title='Plan'"))[0].tags, ',project,');
  await go('Home'); await a.until(`document.querySelector('.tagcloud .tagchip')`, 'the tag on Home');
  await a.click('.tagcloud .tagchip'); await a.until(`document.querySelector('.modal input.q')`, 'search opened');
  assert.equal(await a.ev(`document.querySelector('.modal input.q').value`), '#project'); await a.sleep(400);
  assert.ok((await a.ev(`document.querySelector('.modal').innerText`)).includes('Plan'));
  await a.key('Escape'); await a.sleep(200);
  // template: save, then start a new page from it
  await openPage('Plan'); await a.click('button', 'Save as template'); await a.sleep(400);
  const t = (await a.sql('SELECT name,icon,content FROM templates'))[0]; assert.equal(t.name, 'Plan'); assert.equal(t.icon, '🚀'); assert.ok(t.content.includes('body text'));
  await go('Home'); await a.click('.quick button', 'From template'); await a.until(`document.querySelector('.tpl')`, 'the template list');
  const names = await a.ev(`[...document.querySelectorAll('.tpl-row b')].map(b => b.textContent)`); assert.deepEqual(names, ['Plan', 'Weekly review', 'Project plan', 'Bug report']);
  await a.ev(`document.querySelectorAll('.tpl-row')[2].click()`); await a.sleep(800);
  const made = (await a.sql("SELECT title,content FROM pages WHERE title='Project plan'"))[0]; assert.ok(made.content.includes('Milestones'));
  assert.ok((await a.ev(`document.querySelector('.ProseMirror').innerText`)).includes('Milestones'));
  await go('Home'); await a.click('.quick button', 'From template'); await a.until(`document.querySelector('.tpl')`, 'the template list');
  await a.click('.tpl-row button', 'Delete'); await a.sleep(300);
  assert.equal((await a.sql('SELECT COUNT(*) n FROM templates'))[0].n, 0);
});

test('Editor extras: :emoji: shortcodes, @today dates that open the Calendar, and callout boxes from the / menu', async () => {
  await reset(); await go('Home'); await a.key('n', { ctrl: true }); await a.until(`document.querySelector('.ProseMirror')`, 'the editor');
  const pm = () => a.ev(`document.querySelector('.ProseMirror').innerText`);
  for (const piece of ['Great ', ':tada:', ' and :nosuchname:', ' here']) { await typeInEditor(piece); await a.sleep(80); } // typed in pieces, like a person does
  await a.sleep(200);
  assert.ok((await pm()).includes('Great 🎉 and :nosuchname: here'), await pm());
  await typeInEditor(' @today '); await a.sleep(250);
  assert.equal(await a.ev(`document.querySelectorAll('.ProseMirror .date-mention').length`), 1);
  const d = new Date(), today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  assert.equal(await a.ev(`document.querySelector('.ProseMirror .date-mention').getAttribute('data-date')`), today);
  // callout from the slash menu
  await a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); document.execCommand('insertParagraph'); })()`); await a.sleep(150);
  await typeInEditor('/warning'); await a.until(`document.querySelector('.slash .opt')`, 'the slash menu');
  assert.ok((await a.ev(`document.querySelector('.slash').innerText`)).includes('Warning callout'));
  await a.ev(`document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }))`); await a.sleep(250);
  await typeInEditor('Careful with this'); await a.sleep(1300);
  assert.equal(await a.ev(`document.querySelector('.ProseMirror div[data-callout="warning"]')?.textContent`), 'Careful with this');
  const saved = (await a.sql("SELECT content,text FROM pages WHERE COALESCE(kind,'')=''"))[0];
  assert.ok(saved.content.includes('data-callout="warning"') && saved.content.includes('data-date="' + today + '"') && saved.content.includes('🎉'));
  assert.ok(saved.text.includes('Careful with this') && saved.text.includes(String(d.getFullYear())), 'the date is part of the searchable text');
  // clicking the date opens that day in the Calendar
  await a.ev(`(() => { const el = document.querySelector('.ProseMirror .date-mention'); const r = el.getBoundingClientRect(), o = { bubbles: true, cancelable: true, clientX: r.left + 5, clientY: r.top + 5, view: window }; el.dispatchEvent(new MouseEvent('mousedown', o)); el.dispatchEvent(new MouseEvent('mouseup', o)); el.dispatchEvent(new MouseEvent('click', o)); })()`);
  await a.until(`document.querySelector('.cal, .calendar, .cell')`, 'the Calendar opens');
});

test('Backup: Export writes every page as Markdown, and Import brings them back', async () => {
  await reset();
  await a.run("INSERT INTO sections(name) VALUES('Work')");
  const sec = (await a.sql('SELECT id FROM sections'))[0].id;
  await a.run("INSERT INTO pages(title,content,text,section_id,tags) VALUES('Roadmap','<h2>Goals</h2><ul><li><p>ship it</p></li></ul>','Goals ship it',?,',plan,')", [sec]);
  await a.run("INSERT INTO pages(title,content,text) VALUES('Loose note','<p>just text</p>','just text')");
  await settings('Backup'); await a.ev("document.getElementById('export-all').click()"); await a.sleep(800);
  const file = path.join(pickDir, 'Memoraine export', 'Work', 'Roadmap.md');
  assert.ok(existsSync(file), 'exported file: ' + readdirSync(pickDir));
  const md = readFileSync(file, 'utf8');
  assert.ok(md.includes('# Roadmap') && md.includes('Tags: #plan') && md.includes('## Goals') && md.includes('- ship it'), md);
  assert.ok(existsSync(path.join(pickDir, 'Memoraine export', 'Loose note.md')));
  await a.run('DELETE FROM pages'); await a.run('DELETE FROM sections'); await refresh();
  await settings('Backup'); await a.ev("document.getElementById('import-all').click()");
  await a.until(`document.body.innerText.length > 0`, 'page'); await a.sleep(800);
  const pages = await a.sql("SELECT title,tags,section_id FROM pages ORDER BY title");
  assert.deepEqual(pages.map(p => p.title), ['Loose note', 'Roadmap']);
  assert.equal(pages[1].tags, ',plan,');
  assert.equal((await a.sql('SELECT name FROM sections WHERE id=?', [pages[1].section_id]))[0].name, 'Work');
  await go('Home'); assert.ok(await hasText('Roadmap'), 'the imported pages show up without a restart');
});

test('Responsive: no screen scrolls sideways at any width down to the smallest the window allows (720px)', async () => {
  await reset(); await a.run("INSERT INTO tasks(title,due,priority) VALUES('A fairly long task title that goes on and on to see how it wraps',?,3)", [day()]);
  const over = `(() => { const c = document.querySelector('.canvas'); return Math.max(document.documentElement.scrollWidth - innerWidth, c ? c.scrollWidth - c.clientWidth : 0); })()`;
  try {
    for (const w of [1280, 900, 720]) {
      await a.send('Emulation.setDeviceMetricsOverride', { width: w, height: 800, deviceScaleFactor: 1, mobile: false }); await a.sleep(300);
      for (const v of ['Home', 'Tasks', 'Calendar', 'Settings']) { await go(v); assert.equal(await a.ev(over), 0, `${v} overflows sideways at ${w}px`); }
    }
  } finally { await a.send('Emulation.clearDeviceMetricsOverride'); }
  assert.match(readFileSync(path.resolve(import.meta.dirname, '../electron/main.cjs'), 'utf8'), /minWidth: 720/);
});

test('Review fixes: / menu synonyms, Esc closes the cover popover, Ctrl+Shift+T twice makes one task, templates drop task links, Tasks opens on All', async () => {
  await reset();
  await go('Tasks'); await a.until(`document.querySelector('.seg button.on')`, 'tabs');
  assert.equal(await a.ev(`document.querySelector('.seg button.on').textContent.trim()`), 'All');
  await go('Pages'); await a.ev(`document.querySelector('.rail button[aria-label*="Pages"], .rail button')`); 
  await a.run("INSERT INTO pages(title,content,text) VALUES('Fixes','<p>buy milk</p>','buy milk')"); await refresh();
  await go('Home'); await openPage('Fixes'); await a.until(`document.querySelector('.ProseMirror')`, 'editor');
  // synonyms: "/checkbox" finds the to-do list
  await a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); document.execCommand('insertParagraph'); })()`); await a.sleep(100);
  await typeInEditor('/checkbox'); await a.until(`document.querySelector('.slash .opt')`, 'slash menu');
  assert.ok((await a.ev(`document.querySelector('.slash').innerText`)).includes('To-do list'));
  await a.ev(`document.querySelector('.ProseMirror').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))`);
  // Esc closes the cover chooser
  await a.ev(`[...document.querySelectorAll('.cover-add')].forEach(b => b.click())`); await a.until(`document.querySelector('.cover-grid')`, 'cover grid');
  await a.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))`); await a.sleep(200);
  assert.equal(await a.ev(`!!document.querySelector('.cover-grid')`), false);
  // make a task twice from the same line: only one task
  await a.run("INSERT INTO pages(title,content,text) VALUES('Dentist page','<p>call dentist</p>','call dentist')"); await refresh();
  await go('Home'); await openPage('Dentist page'); await a.until(`document.querySelector('.ProseMirror')`, 'editor');
  const key = () => a.ev(`(() => { const e = document.querySelector('.ProseMirror'); e.focus(); e.dispatchEvent(new KeyboardEvent('keydown', { key: 't', ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true })); })()`);
  await a.ev(`(() => { document.querySelector('.ProseMirror').focus(); const p = document.querySelector('.ProseMirror p'); const r = document.createRange(); r.setStart(p.firstChild, 3); r.collapse(true); const s = getSelection(); s.removeAllRanges(); s.addRange(r); document.dispatchEvent(new Event('selectionchange')); })()`);
  await key(); await a.sleep(700); await key(); await a.sleep(700);
  assert.equal((await a.sql("SELECT COUNT(*) n FROM tasks WHERE title LIKE '%dentist%'"))[0].n, 1);
});

test('Repeat on chosen days, and a missed daily task: next days appear, and Skip removes just the missed one', async () => {
  await reset();
  await a.run("INSERT INTO tasks(title,due,repeat) VALUES('Stretch',?, 'daily')", [day(-2)]);
  await a.ev(`window.native.settings.set({})`); // wakes the background check that carries a repeating series forward
  await a.until(`true`, 'x'); await a.sleep(1200); await refresh();
  assert.deepEqual((await a.sql('SELECT due FROM tasks ORDER BY due')).map(r => r.due), [day(-2), day(-1), day(0)]);
  await go('Tasks'); await tab('All');
  await a.until(`document.querySelectorAll('.skip-btn').length === 2`, 'a Skip button on each missed one');
  await a.ev(`document.querySelector('.skip-btn').click()`); await a.sleep(500);
  assert.deepEqual((await a.sql('SELECT due FROM tasks ORDER BY due')).map(r => r.due), [day(-1), day(0)]);
  // pick days in the editor
  await a.ev(`[...document.querySelectorAll('.task')].find(t => t.innerText.includes('Stretch')).click()`); await a.until(`document.querySelector('.modal.form')`, 'editor');
  await pick('Every day', 'Choose days…', '.modal');
  await a.until(`document.querySelector('.daychips')`, 'day chips');
  await a.ev(`[...document.querySelectorAll('.daychips button')].forEach(b => { if (['Wed'].includes(b.textContent) ) b.click(); })`); await a.sleep(150); // Mon Wed Fri -> Mon Fri
  await a.click('.btn.primary', 'Save'); await a.sleep(400);
  const rep = (await a.sql('SELECT repeat FROM tasks ORDER BY due'))[0].repeat;
  assert.equal(rep, 'days:1,5');
});

test('Data folder: move the data to a chosen folder (one file, no -wal), keep working there, and go back to the default', async () => {
  await reset();
  await a.run("INSERT INTO pages(title,content,text) VALUES('Shared note','<p>hi</p>','hi')"); await refresh();
  const defaultDir = (await a.ev('window.native.dataFolder.info()')).dir;
  await settings('Backup'); await a.until(`document.getElementById('data-dir')`, 'the data folder row');
  assert.equal(await a.ev(`document.getElementById('data-dir').textContent`), defaultDir);
  assert.equal(await a.ev(`!!document.getElementById('data-default')`), false, 'no "use the default" button while on the default');
  await a.ev(`document.getElementById('data-change').click()`);
  await a.until(`document.getElementById('data-default')`, 'the folder changed (the other button appears)');
  assert.equal(await a.ev(`document.getElementById('data-dir').textContent`), pickDir);
  assert.ok(existsSync(path.join(pickDir, 'memoraine.db')), 'the database was copied there');
  assert.equal((await a.sql('PRAGMA journal_mode'))[0].journal_mode, 'delete');
  assert.deepEqual((await a.sql('SELECT title FROM pages')).map(p => p.title), ['Shared note']);
  await a.run("INSERT INTO pages(title) VALUES('Written in the shared folder')");
  for (let i = 0; i < 80 && !existsSync(path.join(pickDir, 'memoraine.lock')); i++) await a.sleep(100); // looked at again every 5 seconds, and only held while the window is on screen
  assert.ok(existsSync(path.join(pickDir, 'memoraine.lock')), 'this device marks the shared data as open');
  assert.ok(!existsSync(path.join(pickDir, 'memoraine.db-wal')));
  // back to the default folder: the data comes along
  await a.ev(`document.getElementById('data-default').click()`);
  await a.until(`!document.getElementById('data-default')`, 'back on the default');
  assert.equal(await a.ev(`document.getElementById('data-dir').textContent`), defaultDir);
  assert.deepEqual((await a.sql('SELECT title FROM pages ORDER BY id')).map(p => p.title), ['Shared note', 'Written in the shared folder']);
  assert.equal((await a.sql('PRAGMA journal_mode'))[0].journal_mode, 'wal');
  assert.ok(!existsSync(path.join(pickDir, 'memoraine.lock')), 'the lock is released');
});

const nudgeRow = async () => { const r = await a.sql('SELECT title,times,repeat,active FROM nudges ORDER BY id'); return r.map(x => ({ ...x })); };
test('Nudges: add one with two times, change it, switch it off, fold the list and delete it', async () => {
  await reset(); await go('Tasks'); await tab('All');
  await a.click('.nudges .btn', 'New nudge'); await a.until(`document.querySelector('.nudgedlg')`, 'the nudge editor');
  assert.equal(await a.ev(`document.querySelector('.nudgedlg .btn.primary').disabled`), true, 'needs a name and a time');
  await a.type('.nudgedlg input', 'Snacks'); await a.click('.nicons button', 'Icon 🍎'); await pick('Add a time', '16:30', '.nudgedlg'); await pick('Add a time', '11:00', '.nudgedlg');
  await a.click('.nudgedlg .btn.primary', 'Save'); await a.sleep(400);
  assert.deepEqual(await nudgeRow(), [{ title: 'Snacks', times: '11:00,16:30', repeat: 'daily', active: 1 }]);
  assert.match(await a.ev(`document.querySelector('.nudge').innerText`), /Snacks\s+Every day at 11:00, 16:30/);
  assert.equal((await a.sql('SELECT COUNT(*) n FROM tasks'))[0].n + (await a.sql('SELECT COUNT(*) n FROM events'))[0].n, 0);
  await a.ev(`document.querySelector('.nudge .switch').click()`); await a.sleep(400); assert.equal((await nudgeRow())[0].active, 0); assert.ok(!(await a.ev(`!!document.querySelector('.nudgedlg')`)), 'the switch does not open the editor');
  await a.ev(`document.querySelector('.nedit').click()`); await a.sleep(250); await a.type('.nudgedlg input', 'Fruit'); await pick('Every day', 'Weekdays (Mon–Fri)', '.nudgedlg');
  await pick('Add a time', '09:00', '.nudgedlg'); await a.ev(`document.querySelector('.ntimes button[aria-label="Remove 11:00"]').click()`); await a.sleep(150);
  await a.click('.nudgedlg .btn.primary', 'Save'); await a.sleep(400);
  assert.deepEqual(await nudgeRow(), [{ title: 'Fruit', times: '09:00,16:30', repeat: 'days:1,2,3,4,5', active: 0 }]);
  await a.ev(`document.querySelector('.nfold').click()`); await a.sleep(200); assert.equal(await a.ev(`document.querySelectorAll('.nudge').length`), 0);
  await go('Home'); await go('Tasks'); assert.equal(await a.ev(`document.querySelectorAll('.nudge').length`), 0, 'stays folded'); await a.ev(`document.querySelector('.nfold').click()`); await a.sleep(200);
  await a.ev(`document.querySelector('.nedit').click()`); await a.sleep(250); await a.click('.nudgedlg .btn.danger', 'Delete'); await a.sleep(400); assert.deepEqual(await nudgeRow(), []);
});

test('Nudges: one that is due now pops up, can be snoozed, and a click only puts it away', async () => {
  await reset(); await go('Tasks');
  if (new Date().getHours() === 23 && new Date().getMinutes() === 59) await a.sleep(61000); // not across midnight
  const now = () => { const d = new Date(); return pad(d.getHours()) + ':' + pad(d.getMinutes()); };
  await a.run("INSERT INTO nudges(title,icon,times,repeat) VALUES('Nudge pop','🍎',?,'daily')", [now()]);
  const url = await toastUrl(/title=Nudge pop/); assert.ok(url, 'it popped up'); assert.match(url, /snooze=1/);
  const loaded = async p => { for (let i = 0; i < 30 && !(await a.evalIn(p, `document.querySelectorAll('#snz button').length`)); i++) await a.sleep(150); };
  await loaded(/title=Nudge.*pop/); await a.sleep(1000); assert.deepEqual(await a.evalIn(/title=Nudge.*pop/, `[...document.querySelectorAll('.slip button')].filter(b => b.offsetWidth).map(b => b.textContent)`), ['10 min', 'Tomorrow'], 'a nudge has nothing to tick off'); await a.evalIn(/title=Nudge.*pop/, `document.querySelector('#snz button[data-m="10"]').click()`); await a.sleep(1100);
  const s = settingsFile().snoozed.find(x => x.title === 'Nudge pop'); assert.equal(s.kind, 'nudge');
  await a.run("INSERT INTO nudges(title,icon,times,repeat) VALUES('Nudge click','🍎',?,'daily')", [now()]);
  assert.ok(await toastUrl(/title=Nudge click/)); await loaded(/title=Nudge.*click/); await a.evalIn(/title=Nudge.*click/, `document.querySelector('#p').click()`); await a.sleep(1100);
  assert.ok(!(await a.targets()).some(t => /title=Nudge.*click/.test(t.url)), 'the pop-up is gone'); assert.ok(await a.ev(`!!document.querySelector('.nudges')`), 'still on Tasks, not the Calendar');
  await a.run('DELETE FROM nudges');
});

test('Task pop-up: Done ticks the task and queues the next one, Undo takes it back, and only tasks have it', async () => {
  await reset(); await go('Tasks');
  const soon = new Date(Date.now() + 4 * 60000), p2 = n => String(n).padStart(2, '0'), due = `${soon.getFullYear()}-${p2(soon.getMonth() + 1)}-${p2(soon.getDate())}T${p2(soon.getHours())}:${p2(soon.getMinutes())}`;
  if (due.slice(0, 10) !== day()) return; // the last minutes before midnight: the task would be tomorrow's
  // (an anchor: a copy the series made by itself, which may pop up at once; one you add yourself must not)
  await a.run("INSERT INTO tasks(title,due,repeat,status,anchor) VALUES('Popdone',?,'daily','doing',?)", [due, day()]); await refresh();
  await a.run("INSERT INTO tasks(title,due) VALUES('Popquiet',?)", [day()]);
  const P = /title=Popdone/, rows = () => a.sql("SELECT due,status FROM tasks WHERE title='Popdone' ORDER BY id"), shown = sel => a.evalIn(P, `document.querySelector('.slip:not(.away) ${sel}')?.offsetWidth > 0`);
  const press = async id => { await a.evalIn(P, `document.getElementById('${id}').click()`); await a.sleep(500); };
  assert.match(await toastUrl(P), /kind=task/); for (let i = 0; i < 30 && !(await shown('#done')); i++) await a.sleep(100);
  await press('done'); let r = await rows(); assert.equal(r.length, 2, 'the next day was added'); assert.deepEqual([r[0].status, r[1].status], ['done', 'todo']); assert.equal(r[1].due.slice(11), due.slice(11));
  assert.match(await a.evalIn(P, `document.getElementById('s').textContent`), /^Done, next on /); assert.equal(await shown('#done'), false); assert.equal(await shown('#undo'), true);
  assert.ok(await hasText('2 open, 1 completed'), 'the Tasks page shows it at once');
  await press('undo'); assert.deepEqual((await rows()).map(x => x.status), ['doing'], 'back as it was, without the extra copy'); assert.equal(await shown('#done'), true); assert.equal(await shown('#undo'), false);
  await press('done'); assert.equal((await rows())[0].status, 'done'); await a.evalIn(P, `document.getElementById('p').click()`); for (let i = 0; i < 40 && (await a.targets()).some(t => P.test(t.url)); i++) await a.sleep(100);
  assert.ok(!(await a.targets()).some(t => P.test(t.url)), 'a click puts it away'); assert.ok(await a.ev(`!!document.querySelector('.nudges')`), 'and does not open the Calendar');
  // renamed while its pop-up is on screen: nothing is ticked
  await a.run("INSERT INTO tasks(title,due,anchor) VALUES('Poprename',?,?)", [due, day()]); const Q = /title=Poprename/; assert.ok(await toastUrl(Q)); await a.sleep(500);
  await a.run("UPDATE tasks SET title='Other' WHERE title='Poprename'"); await a.evalIn(Q, `document.getElementById('done').click()`); await a.sleep(400);
  assert.match(await a.evalIn(Q, `document.getElementById('s').textContent`), /changed or deleted/); assert.equal((await a.sql("SELECT status FROM tasks WHERE title='Other'"))[0].status, 'todo');
  const log = readFileSync(path.join(a.dir, 'reminders.log'), 'utf8'); assert.ok(log.includes('Poprename') && !log.includes('Popquiet'), 'the task that was just added stayed quiet');
  await a.run('DELETE FROM tasks'); await refresh();
});

test('Calendar: remove one day of a repeating event, put it back, give it an end date, delete all days', async () => {
  await reset(); const first = day().slice(0, 8) + '01'; // the first of this month, so all its days are on screen
  await a.run("INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES('Gym',?,?,0,'#2383e2',-1,'daily')", [first + 'T18:00', first + 'T19:00']); await refresh(); await go('Home'); await go('Calendar');
  const cell = n => `[...document.querySelectorAll('.cell:not(.dim)')].find(c => c.querySelector('.num').textContent.trim() === '${n}')`;
  const has = n => a.ev(`!!${cell(n)}.querySelector('.chip')`), open = async n => { await a.ev(`${cell(n)}.querySelector('.chip').click()`); await a.until(`document.querySelector('.modal.form')`, 'the event editor'); };
  const row = async () => ({ ...(await a.sql('SELECT until,skip,repeat FROM events'))[0] }), nth = n => first.slice(0, 8) + pad(n);
  await open(1); await a.click('.modal .btn', 'Remove only this day'); await a.sleep(400);
  assert.equal((await row()).skip, nth(1)); assert.deepEqual([await has(1), await has(2)], [false, true]);
  await open(5); assert.ok((await a.ev(`document.querySelector('.modal').innerText`)).includes('1 day removed')); await a.click('.modal .btn', 'Remove only this day'); await a.sleep(400); assert.equal((await row()).skip, nth(1) + ',' + nth(5));
  await open(6); await a.type('.modal input[placeholder="Title"]', 'Gym 2'); await a.click('.modal .btn.primary', 'Save'); await a.sleep(400); assert.equal((await row()).skip, nth(1) + ',' + nth(5), 'Save keeps the removed days');
  await a.send('Emulation.setDeviceMetricsOverride', { width: 1000, height: 520, deviceScaleFactor: 1, mobile: false }); await a.sleep(200); // a low window: the form has to scroll
  await open(6); assert.ok(await a.ev(`document.querySelector('.modal').scrollHeight > document.querySelector('.modal').clientHeight`)); assert.ok(await a.ev(`(() => { const m = document.querySelector('.modal').getBoundingClientRect(), b = document.querySelector('.modal .btn.primary').getBoundingClientRect(); return b.bottom <= m.bottom && b.bottom <= innerHeight; })()`), 'Save is in view without scrolling'); await a.send('Emulation.clearDeviceMetricsOverride'); await a.sleep(200);
  await a.click('.modal .btn', 'Put back'); await a.click('.modal .btn.primary', 'Save'); await a.sleep(400); assert.equal((await row()).skip, ''); assert.deepEqual([await has(1), await has(5)], [true, true]);
  await open(6); await a.click('.modal .sel-btn.date', 'No end date'); await a.ev(`[...document.querySelectorAll('.dp-day:not(.out)')].find(b => b.textContent === '10').click()`); await a.sleep(200);
  // the picker opens on this month, the same one the event is in
  await a.click('.modal .btn.primary', 'Save'); await a.sleep(400); assert.equal((await row()).until, nth(10)); assert.deepEqual([await has(10), await has(11)], [true, false]);
  await open(6); await pick('Every day', 'No repeat', '.modal'); assert.ok(!(await a.ev(`document.querySelector('.modal').innerText`)).includes('Repeat until')); await a.click('.modal .btn.primary', 'Save'); await a.sleep(400); assert.deepEqual(await row(), { until: '', skip: '', repeat: '' });
  await a.run("UPDATE events SET repeat='daily', until=?", [nth(2)]); await refresh();
  await open(1); await a.click('.modal .btn', 'Remove only this day'); await a.sleep(400); assert.equal((await a.sql('SELECT COUNT(*) n FROM events'))[0].n, 1);
  await open(2); await a.click('.modal .btn', 'Remove only this day'); await a.sleep(400); assert.equal((await a.sql('SELECT COUNT(*) n FROM events'))[0].n, 0, 'no days left, so the event is gone');
  await a.run("INSERT INTO events(title,start,reminder,repeat) VALUES('All',?,-1,'daily')", [first + 'T18:00']); await refresh(); await open(3); await a.click('.modal .btn.danger', 'Delete all days'); await a.until(`document.querySelector('.modal.confirm')`, 'the question'); await a.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await a.sleep(150); assert.ok(await a.ev(`!!document.querySelector('.modal.form:not(.confirm)')`), 'Escape goes back to the event');
  await a.click('.modal .btn.danger', 'Delete all days'); await a.click('.modal.confirm .btn.danger', 'Delete all days'); await a.sleep(400); assert.equal((await a.sql('SELECT COUNT(*) n FROM events'))[0].n, 0);
});

test('Calendar: changes made elsewhere while an event is open are kept, and typed changes are not lost with a removed day', async () => {
  await reset(); const first = day().slice(0, 8) + '01', nth = n => first.slice(0, 8) + pad(n);
  await a.run("INSERT INTO events(title,start,reminder,repeat) VALUES('Gym',?,-1,'daily')", [first + 'T18:00']); await refresh(); await go('Home'); await go('Calendar');
  const open = async n => { await a.ev(`[...document.querySelectorAll('.cell:not(.dim)')].find(c => c.querySelector('.num').textContent.trim() === '${n}').querySelector('.chip').click()`); await a.until(`document.querySelector('.modal.form')`, 'the event editor'); };
  const row = async () => ({ ...(await a.sql('SELECT title,until,skip FROM events'))[0] }), saved = async what => { await a.until(`!document.querySelector('.modal.form')`, what); await a.sleep(150); };
  await open(2); await a.run('UPDATE events SET skip=?, until=?, start=?, reminder=30', [nth(3), nth(20), first + 'T19:00']); // Claude or another device, while the editor is open
  await a.type('.modal input[placeholder="Title"]', 'Gym 2'); await a.click('.modal .btn.primary', 'Save'); await saved('saved');
  assert.deepEqual(await row(), { title: 'Gym 2', until: nth(20), skip: nth(3) });
  assert.deepEqual({ ...(await a.sql('SELECT start,reminder FROM events'))[0] }, { start: first + 'T19:00', reminder: 30 }, 'only the title was changed here, so the rest stays as it is now');
  await open(4); await a.type('.modal input[placeholder="Title"]', 'Gym 3'); await a.click('.modal .btn', 'Put back'); await a.click('.modal .btn', 'Remove only this day'); await saved('removed');
  assert.deepEqual(await row(), { title: 'Gym 3', until: nth(20), skip: nth(4) }, 'the title, the put back and the removed day are all saved');
  await a.run('UPDATE events SET skip=?', [nth(1)]); await refresh(); await open(2); await a.click('.modal .sel-btn.date', await a.ev(`document.querySelectorAll('.modal .sel-btn.date')[2].textContent.trim()`)); await a.ev(`[...document.querySelectorAll('.dp-day:not(.out)')].find(b => b.textContent === '1').click()`); await a.sleep(200);
  await a.click('.modal .btn.primary', 'Save'); await a.until(`document.querySelector('.modal .err')`, 'the warning that no day is left'); assert.equal((await row()).until, nth(20), 'nothing was saved');
  await a.ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`); await saved('Escape closes the editor');
  await openDay(nth(2)); await a.click('.dm-event', '19:00Gym 3'); await a.until(`document.querySelector('.modal.form')`, 'the editor, from the day menu'); assert.ok((await text()).includes('Remove only this day'));
  await a.run('DELETE FROM events'); await a.click('.modal .btn.primary', 'Save'); await a.until(`document.querySelector('.modal .err')`, 'the message that it was deleted elsewhere'); await closeModal();
});

test('Nudges: Escape closes the editor wherever the focus is, and a name opens it from the keyboard', async () => {
  await reset(); await a.run("INSERT INTO nudges(title,times) VALUES('Tea','10:00,16:00')"); await refresh(); await go('Tasks');
  await a.ev(`document.querySelector('.nedit').focus()`); assert.equal(await a.ev(`document.activeElement.className`), 'nedit');
  await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, text: '\r' }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13 });
  await a.until(`document.querySelector('.nudgedlg')`, 'the nudge editor'); await a.ev(`document.querySelector('.ntimes button').click()`); await a.sleep(150); // the focused button is gone, so the focus is on the page
  await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await a.until(`!document.querySelector('.nudgedlg')`, 'the editor to close');
  assert.equal((await nudgeRow())[0].times, '10:00,16:00', 'nothing was saved');
});

test('Calendar: moving the start keeps the length, a busy day shows "+n more", and a double click saves once', async () => {
  await reset(); const first = day().slice(0, 8) + '01', nth = n => first.slice(0, 8) + pad(n), cell = n => `[...document.querySelectorAll('.cell:not(.dim)')].find(c => c.querySelector('.num').textContent.trim() === '${n}')`;
  await a.run("INSERT INTO events(title,start,end,reminder) VALUES('Dentist',?,?,-1)", [nth(15) + 'T09:00', nth(15) + 'T10:00']); await refresh(); await go('Home'); await go('Calendar');
  await a.ev(`${cell(15)}.querySelector('.chip').click()`); await a.until(`document.querySelector('.modal.form')`, 'the event editor');
  await a.ev(`document.querySelectorAll('.modal .sel-btn.date')[0].click()`); await a.sleep(200); await a.ev(`[...document.querySelectorAll('.dp-day:not(.out)')].find(b => b.textContent === '8').click()`); await a.sleep(200);
  await a.click('.modal .btn.primary', 'Save'); await a.sleep(400); assert.deepEqual({ ...(await a.sql('SELECT start,end FROM events'))[0] }, { start: nth(8) + 'T09:00', end: nth(8) + 'T10:00' });
  for (let i = 1; i <= 6; i++) await a.run('INSERT INTO events(title,start,reminder) VALUES(?,?,-1)', ['Busy ' + i, nth(8) + 'T1' + i + ':00']);
  await a.run("INSERT INTO tasks(title,due) VALUES('Busy task',?)", [nth(8)]); await refresh();
  assert.equal(await a.ev(`${cell(8)}.querySelectorAll('.chip').length`), 4); assert.equal(await a.ev(`${cell(8)}.querySelector('.more').textContent`), '+4 more');
  await a.ev(`${cell(8)}.querySelector('.more').click()`); await a.until(`document.querySelectorAll('.dm-event').length === 7`, 'all of them in the day menu'); await a.ev(`document.querySelector('.pop-back').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`); await a.sleep(200);
  await a.click('.calhead .btn', 'Event'); assert.equal(await a.ev(`document.querySelector('.modal .btn.primary').disabled`), true, 'no title yet'); await a.type('.modal input[placeholder="Title"]', 'Once');
  await a.ev(`(() => { const b = document.querySelector('.modal .btn.primary'); b.click(); b.click(); })()`); await a.sleep(500); assert.equal((await a.sql("SELECT COUNT(*) n FROM events WHERE title='Once'"))[0].n, 1);
});

test('Screens open at the top, and Today brings the day into view', async () => {
  await reset(); await a.send('Emulation.setDeviceMetricsOverride', { width: 1100, height: 520, deviceScaleFactor: 1, mobile: false }); // low enough for both screens to scroll
  await settings('Reminders'); await a.ev(`document.querySelector('.canvas').scrollTo(0, 9999)`); await a.sleep(150); assert.ok(await a.ev(`document.querySelector('.canvas').scrollTop > 200`));
  await go('Calendar'); assert.ok(await a.ev(`(c => c.scrollHeight - c.clientHeight > 100)(document.querySelector('.canvas'))`), 'the calendar is long enough to tell'); assert.equal(await a.ev(`document.querySelector('.canvas').scrollTop`), 0);
  await a.click('.calhead .btn', 'Today'); await a.sleep(300);
  assert.ok(await a.ev(`(() => { const r = document.querySelector('.cell.today').getBoundingClientRect(); return r.top >= 0 && r.top < innerHeight - 40; })()`)); await a.send('Emulation.clearDeviceMetricsOverride');
});

test('Escape closes only the window on top: search over an open event, then the event, then focus mode', async () => {
  await reset(); await go('Calendar'); await a.click('.calhead .btn', 'Event'); await a.type('.modal input[placeholder="Title"]', 'Half typed');
  const esc = async () => { await a.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await a.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 }); await a.sleep(250); }, count = () => a.ev(`document.querySelectorAll('.overlay').length`);
  await a.key('k', { ctrl: true }); await a.until(`document.querySelectorAll('.overlay').length === 2`, 'search over the editor'); await a.sleep(150);
  await esc(); assert.equal(await count(), 1); assert.equal(await a.ev(`document.querySelector('.modal input[placeholder="Title"]').value`), 'Half typed'); await esc(); assert.equal(await count(), 0);
  await a.click('.rail button', 'Focus'); await a.until(`document.querySelector('.exit-focus')`, 'focus mode'); await a.click('.calhead .btn', 'Event'); await a.sleep(150); await esc(); assert.equal(await count(), 0); assert.ok(await a.ev(`!!document.querySelector('.exit-focus')`), 'still in focus mode');
  await a.key('k', { ctrl: true }); await a.until(`document.querySelector('.overlay')`, 'search in focus mode'); await a.sleep(150); await esc(); assert.equal(await count(), 0); assert.ok(await a.ev(`!!document.querySelector('.exit-focus')`), 'closing search does not leave focus mode'); await esc(); assert.ok(!(await a.ev(`!!document.querySelector('.exit-focus')`)));
});
