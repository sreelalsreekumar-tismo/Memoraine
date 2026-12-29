// The pop-ups in the real app, in the situations where something else happens at the same moment.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { launch } from './harness.mjs';
const { migrate } = createRequire(import.meta.url)('../electron/schema.cjs');
const pad = n => String(n).padStart(2, '0');
const stamp = (min = 0) => { const d = new Date(Date.now() + min * 60000); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const nearMidnight = () => stamp(6).slice(0, 10) !== stamp().slice(0, 10); // the task would be tomorrow's
const OLD = '2020-01-01 08:00:00'; // made long ago, so it may pop up at once
async function withApp(opts, fn) { const a = await launch(opts); try { await fn(a); } finally { await a.close(); } }
const wait = async (fn, what, ms = 25000) => { const end = Date.now() + ms; while (Date.now() < end) { const r = await fn(); if (r) return r; await new Promise(r => setTimeout(r, 100)); } throw new Error('timed out: ' + what); };
const popup = (a, re) => ({
  ready: () => wait(() => a.evalIn(re, `!!document.querySelector('.slip:not(.away)') && !document.querySelector('.fold')`).catch(() => false), 'the pop-up ' + re),
  ev: js => a.evalIn(re, js), text: () => a.evalIn(re, `document.getElementById('s').textContent`),
  there: async () => (await a.targets()).some(t => /toast\.html/.test(t.url) && re.test(t.url)),
});
const snoozed = a => { try { return JSON.parse(fs.readFileSync(path.join(a.dir, 'settings.json'), 'utf8')).snoozed || []; } catch { return []; } };

test('Done and Undo write nothing while another device works with the shared data, and work again afterwards', async t => {
  if (nearMidnight()) return t.skip('too close to midnight');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mem-e2e-pop-')), file = path.join(dir, 'memoraine.db'), lock = path.join(dir, 'memoraine.lock');
  const db = fn => { const d = new DatabaseSync(file); try { return fn(d); } finally { d.close(); } }, status = () => db(d => d.prepare("SELECT status FROM tasks WHERE title='Shared'").get().status);
  const theirs = () => fs.writeFileSync(lock, JSON.stringify({ device: 'home-laptop', at: Date.now() }));
  db(d => { migrate(d); d.prepare("INSERT INTO tasks(title,due,created_at) VALUES('Shared',?,?)").run(stamp(4), OLD); }); theirs();
  await withApp({ prepare: d => fs.writeFileSync(path.join(d, 'location.json'), JSON.stringify({ dir })), env: { MEMORAINE_ANSWERS: '{"lock":0}' } }, async a => { // "Close it here": the app goes to the tray
    const p = popup(a, /title=Shared/); await p.ready();
    await p.ev(`document.getElementById('done').click()`); await wait(async () => /In use on home-laptop, so nothing was ticked/.test(await p.text()), 'the reason'); assert.equal(status(), 'todo');
    assert.equal(await p.ev(`document.getElementById('done').offsetWidth > 0`), true, 'Done can be tried again');
    fs.rmSync(lock); await p.ev(`document.getElementById('done').click()`); await wait(() => status() === 'done', 'ticked now that the other device is gone');
    await wait(() => p.ev(`document.getElementById('undo').offsetWidth > 0`), 'Undo'); theirs();
    await p.ev(`document.getElementById('undo').click()`); await wait(async () => /In use on home-laptop, so nothing was undone/.test(await p.text()), 'the reason'); assert.equal(status(), 'done');
  });
});

test('Snooze is kept when another pop-up is clicked right after it, and a renamed task comes back with its new name', async t => {
  if (nearMidnight()) return t.skip('too close to midnight');
  await withApp({}, async a => {
    await a.run('INSERT INTO tasks(title,due,created_at) VALUES(?,?,?),(?,?,?)', ['Callbank', stamp(4), OLD, 'Second', stamp(4), OLD]);
    const one = popup(a, /title=Callbank/), two = popup(a, /title=Second/); await one.ready(); await two.ready();
    // at the same moment: "Tomorrow" on the first, and the main process closes every pop-up because the second one was clicked
    await Promise.all([one.ev(`document.querySelector('#snz button[data-m="tomorrow"]').click()`), two.ev(`window.toast.click()`)]);
    await wait(async () => !(await one.there()) && !(await two.there()), 'both pop-ups gone');
    const s = snoozed(a); assert.deepEqual(s.map(x => x.title), ['Callbank'], 'the snooze was saved'); assert.equal(new Date(s[0].at).toDateString(), new Date(Date.now() + 864e5).toDateString());
    await a.run("UPDATE tasks SET title='Callbankloan' WHERE title='Callbank'");
    await a.ev(`window.native.settings.set({ snoozed: [{ ...${JSON.stringify(s[0])}, at: Date.now() - 1000 }] })`);
    const back = popup(a, /title=Callbankloan/); await back.ready(); await back.ev(`document.getElementById('done').click()`);
    await wait(async () => (await a.sql("SELECT status FROM tasks WHERE title='Callbankloan'"))[0].status === 'done', 'Done works under the new name');
  });
});

test('A snoozed pop-up folds away and closes by itself; Done in the last moment still offers Undo', async t => {
  if (nearMidnight()) return t.skip('too close to midnight');
  await withApp({}, async a => {
    await a.run('INSERT INTO tasks(title,due,created_at) VALUES(?,?,?),(?,?,?)', ['Later', stamp(4), OLD, 'Intime', stamp(4), OLD]);
    const later = popup(a, /title=Later/), p = popup(a, /title=Intime/); await later.ready(); await p.ready();
    await p.ev(`stay(1); document.getElementById('done').click(); 'ok'`); // its time runs out while the task is being saved
    await a.sleep(900); assert.equal(await p.there(), true); assert.match(await p.text(), /^Done/); assert.equal(await p.ev(`document.getElementById('undo').offsetWidth > 0`), true);
    await p.ev(`stay(1); document.getElementById('undo').click(); 'ok'`); await a.sleep(900); assert.equal(await p.there(), true); assert.equal((await a.sql("SELECT status FROM tasks WHERE title='Intime'"))[0].status, 'todo');
    await later.ev(`document.querySelector('#snz button[data-m="10"]').click()`); await wait(async () => !(await later.there()), 'closed', 3000); assert.equal(snoozed(a).length, 1);
  });
});

test('In a low window the / menu stays below the top bar and off the line you are typing, and its first item can be clicked', async () => {
  await withApp({}, async a => {
    await a.run("INSERT INTO pages(title,content) VALUES('Low',?)", ['<p>line</p>'.repeat(12)]); await a.ev('window.dispatchEvent(new Event("focus"))'); await a.sleep(400);
    await a.ev(`[...document.querySelectorAll('.list-row')].find(e => e.textContent.includes('Low')).click()`); await a.until(`document.querySelector('.ProseMirror')?.innerText.includes('line')`, 'the page');
    for (const height of [600, 480]) {
      await a.send('Emulation.setDeviceMetricsOverride', { width: 1000, height, deviceScaleFactor: 1, mobile: false }); await a.sleep(250);
      // the line closest to 60% of the height: too little room for the whole menu below it
      await a.ev(`(() => { const c = document.querySelector('.canvas'), ps = [...document.querySelectorAll('.ProseMirror p')]; c.scrollTop = 0; const p = ps.sort((x, y) => Math.abs(x.getBoundingClientRect().top - innerHeight * .6) - Math.abs(y.getBoundingClientRect().top - innerHeight * .6))[0]; p.id = 'here'; document.querySelector('.ProseMirror').focus(); const s = getSelection(); s.selectAllChildren(p); document.execCommand('insertText', false, '/'); })()`);
      await a.until(`document.querySelector('.slash .opt')`, 'the menu'); await a.sleep(250);
      const r = await a.ev(`(() => { const m = document.querySelector('.slash').getBoundingClientRect(), bar = document.querySelector('.titlebar').getBoundingClientRect(), s = getSelection().getRangeAt(0), l = (s.startContainer.nodeType === 3 ? s.startContainer.parentElement : s.startContainer).getBoundingClientRect(), o = document.querySelector('.slash .opt').getBoundingClientRect(); return { top: m.top, bottom: m.bottom, bar: bar.bottom, line: [l.top, l.bottom], h: innerHeight, hit: !!document.elementFromPoint(o.left + 20, o.top + 3).closest('.slash'), region: getComputedStyle(document.querySelector('.slash')).webkitAppRegion || getComputedStyle(document.querySelector('.slash')).getPropertyValue('-webkit-app-region') }; })()`);
      assert.ok(r.top >= r.bar, `below the top bar at ${height}: ${JSON.stringify(r)}`); assert.ok(r.bottom <= r.h, `inside the window at ${height}: ${JSON.stringify(r)}`);
      assert.ok(r.bottom <= r.line[0] + 6 || r.top >= r.line[1] - 6, `not over the line at ${height}: ${JSON.stringify(r)}`); assert.equal(r.hit, true); assert.equal(r.region, 'no-drag');
      await a.ev(`(() => { document.execCommand('delete'); })()`); await a.until(`!document.querySelector('.slash')`, 'the menu to close');
    }
  });
});
