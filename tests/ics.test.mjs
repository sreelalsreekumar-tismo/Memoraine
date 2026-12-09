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
