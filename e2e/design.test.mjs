// What the planner design promises: the tear-off date on the forms, groups in the task list, the month that fills the window, and the phone's quick dates and day list.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { launch } from './harness.mjs';
import { launchMobile, browserAvailable } from './mobile-harness.mjs';

const pad = n => String(n).padStart(2, '0');
const at = n => { const d = new Date(); d.setDate(d.getDate() + n); return d; };
const day = (n = 0) => { const d = at(n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
let a, m;
before(async () => { [a, m] = await Promise.all([launch(), browserAvailable ? launchMobile() : null]); });
after(async () => { await Promise.all([a?.close(), m?.close()]); });
const go = async name => { await a.click('.rail button', name); await a.sleep(250); };
const refresh = async () => { await a.ev('window.dispatchEvent(new Event("focus"))'); await a.sleep(350); };
const size = (width, height) => a.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
const leaf = `document.querySelector('.modal .leaf').innerText.replace(/\\s+/g, ' ').trim()`;
const scroll = `(c => c.scrollHeight - c.clientHeight)(document.querySelector('.canvas'))`;

test('Tasks: All is grouped by when things are due; red marks only what is late', async () => {
  await a.run("INSERT INTO tasks(title,due,priority,status) VALUES('Late one',?,0,'todo'),('Now one',?,3,'todo'),('Next one',?,2,'todo'),('Some day',NULL,0,'todo'),('Old one',?,0,'done')", [day(-2), day(), day(1), day(-2)]); await refresh(); await go('Tasks');
  const groups = () => a.ev(`[...document.querySelectorAll('.tasklist section')].map(s => s.querySelector('h4').childNodes[0].textContent.trim() + ': ' + [...s.querySelectorAll('.task .grow')].map(e => e.textContent.trim()).join(', '))`);
  assert.deepEqual(await groups(), ['Overdue: Late one', 'Today: Now one', 'Later: Next one', 'No date: Some day']);
  const red = await a.ev(`(() => { const d = document.createElement('i'); d.style.color = 'var(--danger)'; document.querySelector('.app').append(d); const c = getComputedStyle(d).color; d.remove(); return [...document.querySelectorAll('.tasklist .tag')].filter(e => getComputedStyle(e).color === c).length; })()`);
  assert.equal(red, 1, 'only the late date is red, not high priority');
  await a.type('.tsearch input', 'one'); await a.sleep(200); assert.deepEqual(await groups(), [], 'a search is one plain list'); await a.type('.tsearch input', ''); await a.sleep(150);
});

test('Task and event forms: the leaf shows the chosen date and time, and nothing has a shadow', async () => {
  await go('Tasks'); await a.ev(`[...document.querySelectorAll('.task .grow')].find(e => e.textContent.includes('Some day')).click()`); await a.until(`document.querySelector('.modal .leaf')`, 'the leaf');
  assert.match(await a.ev(leaf), /^No date/); assert.equal(await a.ev(`getComputedStyle(document.querySelector('.modal')).boxShadow`), 'none');
  await a.click('.modal .btn', 'Cancel'); await a.sleep(300);
  await a.run("INSERT INTO events(title,start,end,reminder,repeat,all_day) VALUES('Dentist',?,?,-1,'',0)", [day() + 'T09:30', day() + 'T10:15']); await refresh(); await go('Calendar');
  await a.ev(`document.querySelector('.cell.today .chip').click()`); await a.until(`document.querySelector('.modal .leaf')`, 'the event form');
  const names = await a.ev(`[new Date().toLocaleDateString(undefined, { weekday: 'long' }), new Date().toLocaleDateString(undefined, { month: 'long' })]`);
  assert.equal(await a.ev(leaf), `${names[0]} ${at(0).getDate()} ${names[1]} 09:30 to 10:15`);
  await a.ev(`document.querySelector('.modal .switch').click()`); await a.sleep(150); assert.doesNotMatch(await a.ev(leaf), /09:30/, 'all day: no time on the leaf');
  assert.deepEqual(await a.ev(`[...document.querySelectorAll('.modal .colors button')].map(b => !!b.getAttribute('aria-label'))`), Array(6).fill(true), 'every colour has a name');
  await a.click('.modal .btn', 'Cancel'); await a.sleep(300);
});

test('Calendar: five or six weeks as the month needs, filling the window without a scroll bar', async () => {
  await a.run('DELETE FROM events'); await a.run('DELETE FROM tasks'); await refresh(); await size(1360, 860); await go('Calendar');
  for (let i = 0; i < 12; i++) {
    const s = await a.ev(`({ cells: document.querySelectorAll('.cell').length, last: +[...document.querySelectorAll('.cell:not(.dim) .num')].at(-1).textContent, first: [...document.querySelectorAll('.cell')].findIndex(c => !c.classList.contains('dim')), over: ${scroll}, gap: innerHeight - document.querySelector('.grid.cal').getBoundingClientRect().bottom, title: document.querySelector('.doc h1').textContent })`);
    assert.equal(s.cells, s.first + s.last > 35 ? 42 : 35, s.title); assert.ok(s.last >= 28);
    if (s.cells === 35) { assert.ok(s.over <= 0, `${s.title} scrolls by ${s.over}px`); assert.ok(s.gap < 40, `${s.title} leaves ${s.gap}px empty`); }
    await a.ev(`document.querySelectorAll('.calhead .iconbtn, .calhead button')[1 + [...document.querySelectorAll('.calhead button')].findIndex(b => b.textContent.trim() === 'Today')].click()`); await a.sleep(80);
  }
  await a.send('Emulation.clearDeviceMetricsOverride');
});

test('Settings: one section at a time, and it stays open when you come back', async () => {
  await go('Settings'); assert.equal(await a.ev(`document.querySelectorAll('.setbody h2').length`), 1);
  for (const s of await a.ev(`[...document.querySelectorAll('.setnav button')].map(b => b.textContent)`)) { await a.click('.setnav button', s); await a.sleep(80); assert.equal(await a.ev(`document.querySelector('.setbody h2').textContent`), s); }
  await a.click('.setnav button', 'Backup'); await go('Home'); await go('Settings'); assert.equal(await a.ev(`document.querySelector('.setbody h2').textContent`), 'Backup'); await a.click('.setnav button', 'Appearance');
});

test('Nudges: the icons the app supplies are drawn; an emoji of your own stays as it is', async () => {
  await a.run("INSERT INTO nudges(title,icon,times,repeat,active) VALUES('Water','💧','09:00','daily',0),('Cat','🐈','10:00','daily',0)"); await refresh(); await go('Tasks');
  assert.deepEqual(await a.ev(`[...document.querySelectorAll('.nudge')].map(n => !!n.querySelector('svg.popicon'))`), [true, false]); assert.ok(await a.ev(`document.querySelector('.nudges').innerText.includes('🐈')`));
});

test('Today: each event is listed once, one row stands out, and the text says what is on, what is next and what is late', async t => {
  const h = new Date().getHours(); if (h < 2 || h > 20) return t.skip('too close to midnight');
  const at = m => { const d = new Date(Date.now() + m * 60000); return `${day()}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  await size(1360, 860); await a.run('DELETE FROM events'); await a.run('DELETE FROM tasks'); const s = [at(-90), at(-60), at(-10), at(30), at(95), at(125)];
  await a.run("INSERT INTO events(title,start,end,reminder,repeat,all_day) VALUES('Standup',?,?,-1,'',0),('Review',?,?,-1,'',0),('Lunch',?,?,-1,'',0)", s);
  await a.run("INSERT INTO tasks(title,due) VALUES('Late one',?),('Timed one',?)", [day(-2), day() + 'T23:50']); await refresh(); await a.until(`document.querySelectorAll('.dock .ev').length === 3`, 'the events');
  const rows = () => a.ev(`[...document.querySelectorAll('.dock .ev')].map(e => [e.className.replace('ev', '').trim(), e.querySelector('.nm small')?.textContent ?? ''])`), time = x => x.slice(11);
  let r = await rows(); assert.deepEqual(r.slice(0, 2), [['past', 'Ended ' + time(s[1])], ['next', 'Now, ends ' + time(s[3])]]); assert.equal(r[2][0], ''); assert.match(r[2][1], new RegExp('^Starts in 1 h 3[3-5] min, ends ' + time(s[5]) + '$'));
  await a.run("DELETE FROM events WHERE title='Review'"); await refresh(); r = await rows(); assert.deepEqual(r.map(x => x[0]), ['past', 'next'], 'with nothing on now, the next one stands out');
  const dock = await a.ev(`document.querySelector('.dock').innerText`); assert.equal(dock.split('Lunch').length, 2, 'listed once'); assert.match(dock, /Overdue since/); assert.match(dock, /Due at 23:50/);
  await a.send('Emulation.clearDeviceMetricsOverride');
});

const opts = { skip: !browserAvailable && 'no Edge or Chrome found' };
const tab = async name => { await m.click('.mtab', name); await m.sleep(350); };
const put = (sel, v) => m.ev(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);

test('Phone: Today and Tomorrow are one tap when adding a task, and the date sits at the right of the name', opts, async () => {
  await tab('Tasks'); await put('input.grow', 'Buy stamps'); await m.click('.btn.pick', 'Tomorrow'); await m.sleep(100);
  assert.equal(await m.ev(`${m.q('.btn.pick', 'Tomorrow')}.getAttribute('aria-pressed')`), 'true');
  await m.click('.btn.primary', 'Add'); await m.sleep(400); assert.deepEqual(await m.sql('SELECT title,due FROM tasks'), [{ title: 'Buy stamps', due: day(1) }]);
  assert.ok(await m.ev(`(() => { const t = document.querySelector('.task'), n = t.querySelector('.grow').getBoundingClientRect(), w = t.querySelector('.when').getBoundingClientRect(); return w.left >= n.right && Math.abs(w.top + w.height / 2 - n.top - n.height / 2) < 6; })()`), 'name and date share a line');
  await m.ev(`document.querySelector('.task .grow').click()`); await m.until(`document.querySelector('.modal .leaf')`, 'tapping the name opens the task'); assert.equal((await m.sql('SELECT status FROM tasks'))[0].status, 'todo', 'only the box ticks it');
  await m.click('.modal .btn', 'Cancel'); await m.sleep(300);
});

test('Phone: Home shows the day, and a tap on a calendar day lists it under the month', opts, async () => {
  await m.run("INSERT INTO events(title,start,end,reminder,repeat) VALUES('Lunch',?,?,-1,'')", [day() + 'T13:00', day() + 'T14:00']); await tab('Calendar'); await tab('Home');
  assert.match(await m.ev(`document.querySelector('.dock.inline').innerText`), /Lunch/);
  await tab('Calendar'); await m.until(`document.querySelector('.dm-event')`, 'today\'s list without a tap'); assert.equal(await m.ev(`!!document.querySelector('.pop-back')`), false, 'a list, not a pop-up');
  const other = await m.ev(`(() => { const c = [...document.querySelectorAll('.cell')].find(x => !x.classList.contains('dim') && !x.classList.contains('today')); c.click(); return c.querySelector('.num').textContent.trim(); })()`); await m.sleep(200);
  assert.equal(await m.ev(`document.querySelector('.cell.picked .num').textContent.trim()`), other);
  await m.click('.calhead .btn', 'Event'); await m.until(`document.querySelector('.modal .leaf')`, 'the form'); assert.equal(await m.ev(`document.querySelector('.modal .leaf b').textContent`), other, 'a new event starts on the picked day'); await m.click('.modal .btn', 'Cancel'); await m.sleep(250);
});

test('Quick capture: the leaf follows the chosen day, a note goes to the Inbox, and a failed save keeps the words', opts, async () => {
  await m.send('Page.addScriptToEvaluateOnNewDocument', { source: `window.capture = { saved: [], closed: 0, fail: false, save: async p => { if (window.capture.fail) return false; window.capture.saved.push(p); return true; }, close: () => { window.capture.closed++; } };` });
  await m.send('Page.navigate', { url: pathToFileURL(path.resolve('electron/capture.html')).href }); await m.until(`document.getElementById('in') && document.getElementById('num').textContent`, 'the box');
  const num = () => m.ev(`document.getElementById('num').textContent`), enter = () => m.ev(`document.getElementById('in').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))`);
  assert.equal(await num(), '–'); await m.click('#chips button', 'Tomorrow'); assert.equal(await num(), String(at(1).getDate())); await m.click('#chips button', 'Next week'); assert.equal(await num(), String(at(7).getDate()));
  await m.click('#chips button', 'Tomorrow'); await m.ev(`document.getElementById('in').value = 'Call Anu'; capture.fail = true`); await enter(); await m.sleep(100);
  assert.match(await m.ev(`document.getElementById('msg').textContent`), /could not be saved/); assert.equal(await m.ev(`document.getElementById('in').value`), 'Call Anu');
  await m.ev('capture.fail = false'); await enter(); await m.sleep(100); assert.deepEqual(await m.ev('capture.saved'), [{ kind: 'task', text: 'Call Anu', due: day(1) }]);
  await m.sleep(750); assert.equal(await m.ev('capture.closed > 0'), true);
});
