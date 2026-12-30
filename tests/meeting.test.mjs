import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);
const { meetingLink, isMeeting } = require('../electron/meeting.cjs'), { parseIcs, expand } = require('../electron/ics.cjs'), { check } = require('../electron/reminders.cjs'), { migrate } = require('../electron/schema.cjs');
const MEET = 'https://meet.google.com/abc-defg-hij';
const feed = lines => `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:1\r\nSUMMARY:Call\r\n${lines.join('\r\n')}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n`;
const rows = lines => expand(parseIcs(feed(lines)), new Date(2026, 11, 1).getTime(), new Date(2026, 11, 31).getTime());

test('the links of Meet, Zoom, Teams and Webex are found in a text, also in HTML', () => {
  assert.equal(meetingLink(`Join here: ${MEET}.`), MEET);
  assert.equal(meetingLink('<a href="https://acme.zoom.us/j/123?pwd=x&amp;from=y">Zoom</a>'), 'https://acme.zoom.us/j/123?pwd=x&from=y');
  assert.equal(meetingLink('(https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d)'), 'https://teams.microsoft.com/l/meetup-join/19%3ameeting_x/0?context=%7b%7d');
  assert.equal(meetingLink('https://acme.webex.com/meet/anu'), 'https://acme.webex.com/meet/anu');
  assert.equal(meetingLink('', undefined, 'see https://example.com/agenda'), '');
});
test('an address that only looks like a meeting is not taken', () => {
  for (const url of ['https://meet.google.com.evil.com/abc-defg-hij', 'http://meet.google.com/abc-defg-hij', 'https://evil.com/?u=https://meet.google.com/abc-defg-hij', 'https://notzoom.us/j/1', 'https://teams.live/meet/1', 'https://support.google.com/meet', 'file:///c:/x.exe', 'javascript:alert(1)', null]) assert.equal(isMeeting(url), false, String(url));
});
test('a Google event brings its Meet link, on every day it repeats, and one moved day can have its own', () => {
  const r = rows(['DTSTART:20261207T100000', 'DTEND:20261207T103000', 'RRULE:FREQ=DAILY;COUNT=3', `X-GOOGLE-CONFERENCE:${MEET}`, 'DESCRIPTION:Notes\\, https://acme.zoom.us/j/9']);
  assert.deepEqual(r.map(x => x.link), [MEET, MEET, MEET], 'the event\'s own meeting comes before one in the text');
  assert.equal(rows(['DTSTART:20261207T100000', 'LOCATION:https://acme.zoom.us/j/9'])[0].link, 'https://acme.zoom.us/j/9');
  assert.equal(rows(['DTSTART:20261207T100000', 'DESCRIPTION:Dial in: https://meet.google.com/abc-\r\n defg-hij\\nBring notes'])[0].link, MEET, 'a folded line and an escaped line break');
  assert.equal(rows(['DTSTART:20261207T100000', 'LOCATION:Room 4'])[0].link, '');
});
test('the reminder of an online meeting carries the link', () => {
  const db = new DatabaseSync(':memory:'); migrate(db); const now = new Date(2026, 11, 9, 9, 55);
  db.prepare("INSERT INTO events(title,start,end,reminder,ext,link) VALUES('Call','2026-12-09T10:00','2026-12-09T10:30',10,'ics',?),('Lunch','2026-12-09T10:00','2026-12-09T10:30',10,'','')").run(MEET);
  assert.deepEqual(check(db, now, new Set()).map(x => [x.title, x.link]), [['Call', MEET], ['Lunch', undefined]]);
});
