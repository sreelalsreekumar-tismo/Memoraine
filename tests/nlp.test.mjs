import test from 'node:test';
import assert from 'node:assert/strict';
import { parseQuickTask as p } from '../src/nlp.ts';

const NOW = new Date(2026, 11, 23, 10, 0); // Wednesday 23 December 2026
const q = s => p(s, NOW);

test('quick task: plain text stays as it is', () => {
  assert.deepEqual(q('Buy milk'), { title: 'Buy milk', due: '', time: '', priority: 0, repeat: '' });
  assert.deepEqual(q('  Call   the   bank  '), { title: 'Call the bank', due: '', time: '', priority: 0, repeat: '' });
  assert.deepEqual(q(''), { title: '', due: '', time: '', priority: 0, repeat: '' });
});

test('quick task: the example from the idea — "call Ravi tomorrow 5pm high weekly"', () => {
  assert.deepEqual(q('call Ravi tomorrow 5pm !high weekly'), { title: 'call Ravi', due: '2026-12-24', time: '17:00', priority: 3, repeat: 'weekly' });
});

test('quick task: relative dates', () => {
  assert.equal(q('x today').due, '2026-12-23'); assert.equal(q('x tomorrow').due, '2026-12-24');
  assert.equal(q('x day after tomorrow').due, '2026-12-25');
  assert.equal(q('x in 3 days').due, '2026-12-26'); assert.equal(q('x in 2 weeks').due, '2027-01-06'); assert.equal(q('x in 1 month').due, '2027-01-23');
  assert.equal(q('x next week').due, '2026-12-30'); assert.equal(q('x next month').due, '2027-01-23');
  assert.equal(q('plan next week trip').title, 'plan trip');
});

test('quick task: weekdays mean the next one coming (today\'s own weekday means a week away)', () => {
  assert.equal(q('x friday').due, '2026-12-25'); assert.equal(q('x on monday').due, '2026-12-28'); assert.equal(q('x next monday').due, '2026-12-28');
  assert.equal(q('x wednesday').due, '2026-12-30'); assert.equal(q('x by fri').due, '2026-12-25');
  assert.equal(q('sat down with the team').due, ''); // "sat" alone is just a word
  assert.equal(q('Meet Sunday').title, 'Meet');
});

test('quick task: calendar dates, with or without a year, rolling to next year when already past', () => {
  assert.equal(q('x jan 5').due, '2027-01-05'); assert.equal(q('x 5 jan').due, '2027-01-05'); assert.equal(q('x December 31st').due, '2026-12-31');
  assert.equal(q('x on 24th december').due, '2026-12-24'); assert.equal(q('x 2026-12-25').due, '2026-12-25');
  assert.equal(q('x dec 1').due, '2027-12-01'); // already past this year
  assert.equal(q('x feb 30').due, ''); assert.equal(q('x 2026-02-31').due, '');
  assert.equal(q('Send report may 5').due, '2027-05-05'); assert.equal(q('may I come').due, ''); // "may" is only a month before a number
  assert.equal(q('pay rent on jan 1 at 9am').title, 'pay rent');
});

test('quick task: times', () => {
  assert.equal(q('x 5pm').time, '17:00'); assert.equal(q('x at 5:30pm').time, '17:30'); assert.equal(q('x 12am').time, '00:00'); assert.equal(q('x 12pm').time, '12:00');
  assert.equal(q('x 17:45').time, '17:45'); assert.equal(q('x at 9').time, '09:00'); assert.equal(q('x noon').time, '12:00'); assert.equal(q('x at midnight').time, '00:00');
  assert.equal(q('x tonight').time, '20:00'); assert.equal(q('x tonight').due, '2026-12-23');
  assert.equal(q('x 13pm').time, ''); assert.equal(q('x 25:00').time, '');
  assert.equal(q('call Ravi 5pm').due, '2026-12-23'); // a time alone means today
  assert.equal(q('buy 3 apples').time, ''); assert.equal(q('buy 3 apples').title, 'buy 3 apples');
});

test('quick task: priority', () => {
  for (const [t, n] of [['!high', 3], ['!h', 3], ['!3', 3], ['!urgent', 3], ['!med', 2], ['!medium', 2], ['!2', 2], ['!low', 1], ['!1', 1], ['high priority', 3], ['low priority', 1], ['medium priority', 2]])
    assert.equal(q(`x ${t}`).priority, n, t);
  assert.equal(q('x ! important').priority, 0); // a lone "!" is not a priority
  assert.equal(q('wow!').priority, 0); assert.equal(q('Review the high priority list').title, 'Review the list');
});

test('quick task: repeats', () => {
  assert.equal(q('x daily').repeat, 'daily'); assert.equal(q('x every day').repeat, 'daily'); assert.equal(q('x every week').repeat, 'weekly'); assert.equal(q('x monthly').repeat, 'monthly');
  assert.equal(q('x yearly').repeat, 'yearly'); assert.equal(q('x annually').repeat, 'yearly');
  const m = q('team sync every monday 10am'); assert.deepEqual(m, { title: 'team sync', due: '2026-12-28', time: '10:00', priority: 0, repeat: 'weekly' });
  assert.equal(q('water plants every friday').due, '2026-12-25');
});

test('quick task: a title left empty stays empty (the caller decides), and punctuation next to tokens is cleaned', () => {
  assert.equal(q('tomorrow 5pm').title, ''); assert.equal(q('Pay bills, tomorrow').title, 'Pay bills,');
  assert.equal(q('Dentist on friday at 3pm').title, 'Dentist'); assert.equal(q('Renew passport by 5 jan').title, 'Renew passport');
});

test('nlp: month maths stays in the month, weekday words inside text are left alone, years are read, "this friday" can be today', () => {
  const jan31 = new Date(2027, 0, 31), fri = new Date(2026, 11, 25); // 25 Dec 2026 is a Friday
  assert.equal(p('pay rent in 1 month', jan31).due, '2027-02-28');
  assert.equal(p('plan next month', jan31).due, '2027-02-28');
  const t = p("Write about Tuesday's meeting", fri); assert.equal(t.due, ''); assert.equal(t.title, "Write about Tuesday's meeting");
  assert.equal(p('Sunday school prep', fri).due, ''); assert.equal(p('Sunday school prep', fri).title, 'Sunday school prep');
  assert.equal(p('call mum friday', fri).due, '2027-01-01');
  assert.equal(p('on friday call mum', fri).due, '2027-01-01');
  assert.equal(p('standup this friday', fri).due, '2026-12-25');
  assert.deepEqual([p('meet 5 jan 2028', fri).due, p('meet 5 jan 2028', fri).title], ['2028-01-05', 'meet']);
  assert.equal(p('meet jan 5, 2028', fri).due, '2028-01-05');
});
