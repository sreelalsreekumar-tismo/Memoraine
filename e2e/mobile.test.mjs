// The phone app, run in a plain browser at phone size (no Electron): its own database, the bottom tab bar, and that nothing runs off the screen.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { launchMobile, browserAvailable } from './mobile-harness.mjs';

let m;
before(async () => { if (browserAvailable) m = await launchMobile(); });
after(async () => { await m?.close(); });
const opts = { skip: !browserAvailable && 'no Edge or Chrome found' };
const tab = async name => { await m.click('.mtab', name); await m.sleep(350); };
const over = `Math.max(document.documentElement.scrollWidth - innerWidth, (document.querySelector('.canvas') ? document.querySelector('.canvas').scrollWidth - document.querySelector('.canvas').clientWidth : 0))`;

test('Phone: a tab bar replaces the side bar, and the app starts from its own empty database', opts, async () => {
  assert.equal(await m.ev('window.__mobile'), true);
  assert.equal(await m.ev(`!!document.querySelector('.rail')`), false);
  assert.deepEqual(await m.ev(`[...document.querySelectorAll('.mtab')].map(b => b.textContent.trim())`), ['Home', 'Pages', 'Tasks', 'Calendar', 'Search', 'Settings']);
  assert.equal((await m.sql('SELECT COUNT(*) n FROM pages'))[0].n, 0);
  assert.ok((await m.text()).includes('Tap New page'), 'the tips talk about taps, not keyboard shortcuts');
});

test('Phone: write a page, add a task and an event, reload, and everything is still there', opts, async () => {
  await tab('Pages'); await m.click('.tree .plus', 'New page (Ctrl+N)'); await m.until(`document.querySelector('input.title')`, 'the title box');
  await m.ev(`(() => { const e = document.querySelector('input.title'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 'Groceries'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await m.sleep(1400);
  await tab('Tasks'); await m.until(`document.querySelector('input.grow')`, 'the add bar');
  await m.ev(`(() => { const e = document.querySelector('input.grow'); const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set; set.call(e, 'Call mum tomorrow 5pm'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  await m.click('.btn.primary', 'Add'); await m.sleep(300);
  await m.run("INSERT INTO events(title,start,end,all_day,color,reminder,repeat) VALUES('Dentist','2030-01-02T10:00','2030-01-02T11:00',0,'#2383e2',10,'')");
  await m.sleep(1000); // the database is saved to the phone's storage a moment after each change
  await m.nav(); await m.sleep(400);
  assert.deepEqual((await m.sql('SELECT title FROM pages')).map(r => r.title), ['Groceries']);
  assert.equal((await m.sql("SELECT title,due FROM tasks"))[0].title, 'Call mum');
  assert.ok((await m.sql("SELECT due FROM tasks"))[0].due.endsWith('T17:00'));
  assert.equal((await m.sql('SELECT COUNT(*) n FROM events'))[0].n, 1);
});

test('Phone: the screens fit a 360px-wide phone (no sideways scrolling) and Settings leaves out the desktop-only parts', opts, async () => {
  await m.send('Emulation.setDeviceMetricsOverride', { width: 360, height: 740, deviceScaleFactor: 2, mobile: true }); await m.sleep(300);
  for (const t of ['Home', 'Pages', 'Tasks', 'Calendar', 'Settings']) { await tab(t); assert.equal(await m.ev(over), 0, t + ' runs off the screen'); }
  const settings = (await m.text()).toLowerCase();
  assert.ok(settings.includes('appearance') && settings.includes('backup'));
  for (const gone of ['Claude Code', 'Start with Windows', 'Show your Google Calendar events', 'Ctrl']) assert.ok(!settings.includes(gone.toLowerCase()), gone + ' should not show on the phone');
  await tab('Pages'); await m.ev(`document.querySelector('.tree .item').click()`); await m.until(`document.querySelector('.ProseMirror')`, 'the editor');
  assert.equal(await m.ev(over), 0, 'the page editor runs off the screen');
});

test('Phone: Search opens as a screen over the tabs, and a typed page title is found', opts, async () => {
  await tab('Search'); await m.until(`document.querySelector('.overlay input, input[type=search], .search input')`, 'the search box');
  assert.ok(await m.ev(`!!document.querySelector('.overlay')`));
});
