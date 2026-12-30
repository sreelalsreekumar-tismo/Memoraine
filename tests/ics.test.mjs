import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const { parseIcs, expand } = createRequire(import.meta.url)('../electron/ics.cjs');
const ms = (y, m, d) => new Date(y, m - 1, d).getTime();
const feed = body => `BEGIN:VCALENDAR\r\n${body}\r\nEND:VCALENDAR\r\n`;
const vevent = lines => `BEGIN:VEVENT\r\n${lines.join('\r\n')}\r\nEND:VEVENT`;

test('a one-off timed event becomes one row at its local time', () => {
  const rows = expand(parseIcs(feed(vevent(['UID:1', 'SUMMARY:Standup', 'DTSTART:20261209T100000', 'DTEND:20261209T103000']))), ms(2026, 12, 1), ms(2026, 12, 31));
  assert.equal(rows.length, 1); assert.equal(rows[0].title, 'Standup'); assert.equal(rows[0].start, '2026-12-09T10:00'); assert.equal(rows[0].all_day, 0);
});
test('an all-day event spanning two days gives two all-day rows', () => {
  const rows = expand(parseIcs(feed(vevent(['UID:2', 'SUMMARY:Trip', 'DTSTART;VALUE=DATE:20261210', 'DTEND;VALUE=DATE:20261212']))), ms(2026, 12, 1), ms(2026, 12, 31));
  assert.deepEqual(rows.map(r => r.start), ['2026-12-10', '2026-12-11']); assert.ok(rows.every(r => r.all_day === 1));
});
test('a weekly repeat with COUNT stops after that many', () => {
  const rows = expand(parseIcs(feed(vevent(['UID:3', 'SUMMARY:Class', 'DTSTART:20261201T090000', 'RRULE:FREQ=WEEKLY;COUNT=3']))), ms(2026, 12, 1), ms(2027, 3, 1));
  assert.deepEqual(rows.map(r => r.start.slice(0, 10)), ['2026-12-01', '2026-12-08', '2026-12-15']);
});
test('an excluded date (EXDATE) is skipped', () => {
  const rows = expand(parseIcs(feed(vevent(['UID:4', 'SUMMARY:Gym', 'DTSTART:20261201T180000', 'RRULE:FREQ=DAILY;COUNT=3', 'EXDATE:20261202T180000']))), ms(2026, 12, 1), ms(2026, 12, 31));
  assert.deepEqual(rows.map(r => r.start.slice(0, 10)), ['2026-12-01', '2026-12-03']);
});
test('a cancelled event is dropped', () => {
  assert.equal(expand(parseIcs(feed(vevent(['UID:5', 'SUMMARY:No', 'STATUS:CANCELLED', 'DTSTART:20261209T100000']))), ms(2026, 12, 1), ms(2026, 12, 31)).length, 0);
});
test('events outside the window are not returned', () => {
  assert.equal(expand(parseIcs(feed(vevent(['UID:6', 'SUMMARY:Far', 'DTSTART:20300101T100000']))), ms(2026, 12, 1), ms(2026, 12, 31)).length, 0);
});
test('a moved occurrence (RECURRENCE-ID) replaces the original', () => {
  const body = vevent(['UID:7', 'SUMMARY:Sync', 'DTSTART:20261201T090000', 'RRULE:FREQ=DAILY;COUNT=2']) + '\r\n' + vevent(['UID:7', 'SUMMARY:Sync moved', 'RECURRENCE-ID:20261202T090000', 'DTSTART:20261202T150000']);
  const rows = expand(parseIcs(feed(body)), ms(2026, 12, 1), ms(2026, 12, 31)).sort((a, b) => a.start.localeCompare(b.start));
  assert.deepEqual(rows.map(r => r.start), ['2026-12-01T09:00', '2026-12-02T15:00']);
});
test('folded long lines and a missing title are handled', () => {
  const rows = expand(parseIcs(feed(vevent(['UID:8', 'SUMMARY:A very long', ' title', 'DTSTART:20261209T100000']))), ms(2026, 12, 1), ms(2026, 12, 31));
  assert.equal(rows[0].title, 'A very longtitle');
  assert.equal(expand(parseIcs(feed(vevent(['UID:9', 'DTSTART:20261209T100000']))), ms(2026, 12, 1), ms(2026, 12, 31))[0].title, '(no title)');
});

// ---- create(): sync, set and remove racing each other ----
const { create } = createRequire(import.meta.url)('../electron/ics.cjs');
const { DatabaseSync } = await import('node:sqlite');
const { migrate } = await import('./helpers.mjs');
const { mkdtempSync, existsSync } = await import('node:fs');
const { tmpdir } = await import('node:os');
const path = await import('node:path');

function harness() {
  const db = new DatabaseSync(':memory:'); migrate(db);
  const file = path.join(mkdtempSync(path.join(tmpdir(), 'ics-')), 'ics.json');
  let changes = 0; const ics = create({ file: () => file, getDb: () => db, onChange: () => changes++ });
  const titles = () => db.prepare("SELECT title FROM events WHERE ext='ics' ORDER BY title").all().map(r => r.title);
  return { db, ics, titles, changes: () => changes };
}
const calendar = title => feed(vevent(['UID:' + title, 'SUMMARY:' + title, 'DTSTART:' + new Date(Date.now() + 864e5).toISOString().slice(0, 10).replace(/-/g, '') + 'T100000']));
/** A fetch whose answers are released by hand, so a test can decide what happens while a request is in flight. */
function gatedFetch(feeds) {
  const calls = [];
  globalThis.fetch = (url) => new Promise(resolve => calls.push({ url, release: () => resolve({ ok: true, status: 200, text: async () => feeds[url] }) }));
  return calls;
}
const tick = () => new Promise(r => setTimeout(r, 10));

async function connect(h, calls, url) { const p = h.ics.set(url); await tick(); calls[calls.length - 1].release(); return p; }

test('removing the calendar while a sync is fetching does not bring the events back', async () => {
  const h = harness(), calls = gatedFetch({ 'https://a/old.ics': calendar('Old') });
  await connect(h, calls, 'https://a/old.ics');
  assert.deepEqual(h.titles(), ['Old']);
  const inFlight = h.ics.sync(); await tick();
  h.ics.remove();
  calls[calls.length - 1].release(); await inFlight;
  assert.deepEqual(h.titles(), []); assert.equal(h.ics.status().connected, false);
});

test('pasting a new address while a sync is running still fetches the new address', async () => {
  const h = harness(), calls = gatedFetch({ 'https://a/old.ics': calendar('Old'), 'https://a/new.ics': calendar('New') });
  await connect(h, calls, 'https://a/old.ics');
  const inFlight = h.ics.sync(); await tick();
  const switching = h.ics.set('https://a/new.ics'); await tick();
  calls[calls.length - 1].release(); await inFlight; await tick(); // the old fetch ends; its result is dropped
  assert.equal(calls[calls.length - 1].url, 'https://a/new.ics');
  calls[calls.length - 1].release();
  const s = await switching;
  assert.equal(s.error, ''); assert.deepEqual(h.titles(), ['New']);
});

test('a failed new address keeps the previous calendar', async () => {
  const h = harness(); let calls = gatedFetch({ 'https://a/old.ics': calendar('Old') });
  await connect(h, calls, 'https://a/old.ics');
  globalThis.fetch = async () => ({ ok: false, status: 404, text: async () => '' });
  const s = await h.ics.set('https://a/bad.ics');
  assert.match(s.error, /404/); assert.equal(h.ics.status().connected, true); assert.deepEqual(h.titles(), ['Old']);
});

test('a meeting link that is added to an event later arrives with the next sync, and an unchanged calendar is not written again', async () => {
  const h = harness(), url = 'https://a/m.ics', feeds = { [url]: calendar('Call') }, calls = gatedFetch(feeds), link = () => h.db.prepare('SELECT link FROM events').get().link;
  await connect(h, calls, url); assert.equal(link(), ''); const before = h.changes();
  const again = async () => { const p = h.ics.sync(); await tick(); calls[calls.length - 1].release(); await p; };
  await again(); assert.equal(h.changes(), before);
  feeds[url] = feeds[url].replace('END:VEVENT', 'X-GOOGLE-CONFERENCE:https://meet.google.com/abc-defg-hij\r\nEND:VEVENT');
  await again(); assert.equal(link(), 'https://meet.google.com/abc-defg-hij'); assert.equal(h.changes(), before + 1);
});

test('two syncs at once share one fetch', async () => {
  const h = harness(), calls = gatedFetch({ 'https://a/x.ics': calendar('One') });
  await connect(h, calls, 'https://a/x.ics');
  const a = h.ics.sync(), b = h.ics.sync(); await tick();
  assert.equal(calls.length, 2); // one for connecting, one shared by both syncs
  calls[1].release(); await Promise.all([a, b]);
});
