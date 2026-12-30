// Read-only subscription to an iCal (.ics) feed, e.g. Google Calendar's "secret address in iCal format".
// Events are expanded (repeats included) for a rolling window and stored in the events table with ext='ics',
// so the calendar, the Today panel and the reminders work on them with no extra code.
const fs = require('fs'), crypto = require('crypto');
const { meetingLink } = require('./meeting.cjs');
const { pad, isoMinute: localIso } = require('./dates.cjs');
const COLOR = '#6f8fbf';
const DAY = 86400000;

/* ---------- parsing ---------- */
function splitProp(line) {
  let q = false, i = 0;
  for (; i < line.length; i++) { const c = line[i]; if (c === '"') q = !q; else if (c === ':' && !q) break; }
  const head = line.slice(0, i), value = line.slice(i + 1), parts = head.split(';'), params = {};
  parts.slice(1).forEach(p => { const k = p.indexOf('='); if (k > 0) params[p.slice(0, k).toUpperCase()] = p.slice(k + 1).replace(/"/g, ''); });
  return { name: parts[0].toUpperCase(), params, value };
}
const unesc = s => s.replace(/\\([nN,;\\])/g, (_, c) => /[nN]/.test(c) ? ' ' : c); // one pass, so an escaped backslash followed by n stays literal
function parseDt(value, params) {
  const m = /^(\d{4})(\d{2})(\d{2})(?:T(\d{2})(\d{2})(\d{2})?(Z)?)?$/.exec(value.trim());
  if (!m) return null;
  const o = { y: +m[1], m: +m[2], d: +m[3] };
  if (m[4] === undefined || params.VALUE === 'DATE') return { ...o, date: true };
  return { ...o, h: +m[4], mi: +m[5], utc: !!m[7], tz: params.TZID || null };
}
function parseIcs(text) {
  const lines = text.replace(/\r?\n[ \t]/g, '').split(/\r?\n/);
  const events = []; let cur = null, alarm = false; // properties inside a VALARM belong to the alarm, not the event
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { cur = { exdates: [] }; continue; }
    if (line === 'END:VEVENT') { if (cur && cur.start) events.push(cur); cur = null; continue; }
    if (!cur) continue;
    if (line === 'BEGIN:VALARM') { alarm = true; continue; }
    if (line === 'END:VALARM') { alarm = false; continue; }
    if (alarm) continue;
    const { name, params, value } = splitProp(line);
    if (name === 'SUMMARY') cur.title = unesc(value);
    else if (name === 'X-GOOGLE-CONFERENCE') cur.conference = unesc(value);
    else if (name === 'LOCATION') cur.location = unesc(value);
    else if (name === 'DESCRIPTION') cur.description = unesc(value);
    else if (name === 'UID') cur.uid = value;
    else if (name === 'STATUS') cur.status = value.toUpperCase();
    else if (name === 'DTSTART') cur.start = parseDt(value, params);
    else if (name === 'DTEND') cur.end = parseDt(value, params);
    else if (name === 'RRULE') cur.rrule = Object.fromEntries(value.split(';').map(p => p.split('=')).filter(p => p[1] !== undefined).map(([k, v]) => [k.toUpperCase(), v]));
    else if (name === 'EXDATE') value.split(',').forEach(v => { const d = parseDt(v, params); if (d) cur.exdates.push(d); });
    else if (name === 'RECURRENCE-ID') cur.recId = parseDt(value, params);
  }
  return events;
}

/* ---------- time zones ---------- */
const formatters = new Map(); // building an Intl.DateTimeFormat is slow and expansion asks for the same zone thousands of times
function tzOffset(ms, tz) {
  let f = formatters.get(tz);
  if (!f) formatters.set(tz, f = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }));
  const p = Object.fromEntries(f.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(ms / 1000) * 1000;
}
/** Instant for a wall-clock time in a zone (UTC, a named zone, or the computer's local zone). */
function instant(y, m, d, h, mi, utc, tz) {
  if (utc) return Date.UTC(y, m - 1, d, h, mi);
  if (tz) {
    try { const g = Date.UTC(y, m - 1, d, h, mi); let t = g - tzOffset(g, tz); const o2 = tzOffset(t, tz); if (g - o2 !== t) t = g - o2; return t; }
    catch { /* unknown zone name (e.g. a Windows zone id): treat as local */ }
  }
  return new Date(y, m - 1, d, h, mi).getTime();
}
const dateKey = o => `${o.y}-${pad(o.m)}-${pad(o.d)}`;
const keyOf = dt => dt.date ? dateKey(dt) : String(instant(dt.y, dt.m, dt.d, dt.h, dt.mi, dt.utc, dt.tz));

/* ---------- recurrence ---------- */
const DOW = { SU: 0, MO: 1, TU: 2, WE: 3, TH: 4, FR: 5, SA: 6 };
const dim = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
/** Candidate dates {y,m,d} of a recurring event, in order, until `stop` returns true. */
function* dates(ev, until, from) {
  const r = ev.rrule, s = ev.start, step = Math.max(1, parseInt(r.INTERVAL || '1', 10));
  const base = Date.UTC(s.y, s.m - 1, s.d), freq = r.FREQ;
  const byday = (r.BYDAY || '').split(',').filter(Boolean).map(x => { const m = /^([+-]?\d+)?([A-Z]{2})$/.exec(x); return m ? { n: m[1] ? +m[1] : 0, dow: DOW[m[2]] } : null; }).filter(Boolean);
  const bymd = (r.BYMONTHDAY || '').split(',').filter(Boolean).map(Number);
  const out = ms => { const d = new Date(ms); return { y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }; };
  if (freq === 'DAILY') for (let k = r.COUNT ? 0 : Math.max(0, Math.floor((from - base) / (step * DAY)) - 1); k < 100000; k++) { const o = out(base + k * step * DAY); if (until(o)) return; yield o; } // starts near the window: older occurrences are skipped
  else if (freq === 'WEEKLY') {
    const days = byday.length ? byday.map(b => b.dow) : [new Date(base).getUTCDay()];
    const wk = new Date(base).getUTCDay(); const start = base - ((wk + 6) % 7) * DAY; // week begins Monday
    for (let k = 0; k < 2000; k++) for (const dow of [...days].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7))) {
      const ms = start + (k * step * 7 + ((dow + 6) % 7)) * DAY; if (ms < base) continue;
      const o = out(ms); if (until(o)) return; yield o;
    }
  } else if (freq === 'MONTHLY' || freq === 'YEARLY') {
    const yearly = freq === 'YEARLY';
    for (let k = 0; k < 1000; k++) {
      const mi = yearly ? 0 : s.m - 1 + k * step, y = yearly ? s.y + k * step : s.y + Math.floor(mi / 12), m = yearly ? s.m : (mi % 12) + 1;
      const days = [];
      if (byday.length && !yearly) for (const b of byday) {
        const all = []; for (let d = 1; d <= dim(y, m); d++) if (new Date(Date.UTC(y, m - 1, d)).getUTCDay() === b.dow) all.push(d);
        const pick = b.n === 0 ? all : [b.n > 0 ? all[b.n - 1] : all[all.length + b.n]]; pick.forEach(d => d && days.push(d));
      } else if (bymd.length && !yearly) bymd.forEach(d => days.push(d < 0 ? dim(y, m) + 1 + d : d));
      else days.push(s.d);
      for (const d of days.sort((a, b) => a - b)) { if (d > dim(y, m) || d < 1) continue; if (Date.UTC(y, m - 1, d) < base) continue; const o = { y, m, d }; if (until(o)) return; yield o; }
    }
  }
}

/** Expand feed events into single-day rows inside [from, to] (ms). */
function expand(events, from, to) {
  const rows = [];
  const overrides = new Set(events.filter(e => e.recId && e.uid).map(e => e.uid + '|' + keyOf(e.recId)));
  const push = (ev, start, end, allDay) => rows.push({ title: ev.title || '(no title)', start, end, all_day: allDay ? 1 : 0, link: ev.link ??= meetingLink(ev.conference, ev.location, ev.description) });
  for (const ev of events) {
    if (ev.status === 'CANCELLED') continue;
    const s = ev.start, allDay = !!s.date;
    const durMs = ev.end && !ev.end.date && !allDay ? instant(ev.end.y, ev.end.m, ev.end.d, ev.end.h, ev.end.mi, ev.end.utc, ev.end.tz) - instant(s.y, s.m, s.d, s.h, s.mi, s.utc, s.tz) : 0;
    const spanDays = allDay && ev.end ? Math.max(1, Math.round((Date.UTC(ev.end.y, ev.end.m - 1, ev.end.d) - Date.UTC(s.y, s.m - 1, s.d)) / DAY)) : 1;
    const emit = o => {
      if (allDay) {
        for (let i = 0; i < Math.min(spanDays, 31); i++) {
          const d = new Date(Date.UTC(o.y, o.m - 1, o.d + i)), t = new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()).getTime();
          if (t >= from && t <= to) push(ev, dateKey({ y: d.getUTCFullYear(), m: d.getUTCMonth() + 1, d: d.getUTCDate() }), null, true);
        }
      } else {
        const t = instant(o.y, o.m, o.d, s.h, s.mi, s.utc, s.tz);
        if (t >= from && t <= to) push(ev, localIso(t), durMs > 0 ? localIso(t + durMs) : null, false);
      }
    };
    if (!ev.rrule) { emit({ y: s.y, m: s.m, d: s.d }); continue; }
    const ex = new Set(ev.exdates.map(keyOf));
    let count = parseInt(ev.rrule.COUNT || '0', 10), n = 0;
    const lim = ev.rrule.UNTIL ? parseDt(ev.rrule.UNTIL, {}) : null;
    const limMs = lim ? (lim.date ? Date.UTC(lim.y, lim.m - 1, lim.d, 23, 59) : instant(lim.y, lim.m, lim.d, lim.h, lim.mi, lim.utc, lim.tz)) : Infinity;
    const stop = o => (count && n >= count) || Date.UTC(o.y, o.m - 1, o.d) - DAY > to || (lim && (lim.date ? dateKey(o) > dateKey(lim) : instant(o.y, o.m, o.d, s.h ?? 0, s.mi ?? 0, s.utc, s.tz) > limMs));
    if (!['DAILY', 'WEEKLY', 'MONTHLY', 'YEARLY'].includes(ev.rrule.FREQ)) { if (!ex.has(allDay ? dateKey(s) : String(instant(s.y, s.m, s.d, s.h, s.mi, s.utc, s.tz)))) emit({ y: s.y, m: s.m, d: s.d }); continue; } // a repeat we cannot expand (e.g. hourly): at least show the first one
    for (const o of dates(ev, stop, from)) {
      n++;
      const k = allDay ? dateKey(o) : String(instant(o.y, o.m, o.d, s.h, s.mi, s.utc, s.tz));
      if (ex.has(k) || (ev.uid && overrides.has(ev.uid + '|' + k))) continue;
      emit(o);
    }
  }
  return rows;
}

const rowMs = start => new Date(start.length === 10 ? start + 'T00:00:00' : start).getTime(); // a date alone is local midnight, like a timed row

/* ---------- sync ---------- */
/** A short name for a calendar address (the address itself is secret and must not be written into the shared database). */
const feedId = url => crypto.createHash('sha256').update(url).digest('hex').slice(0, 16);
/** `use(fn)` runs fn with the open database; `quiet()` is false while another device is working with the same data. */
function create({ file, getDb, use = fn => fn(getDb()), quiet = () => true, onChange }) {
  const EMPTY = { url: '', last: '', count: 0, error: '' };
  let state = { ...EMPTY, reminder: 10 }, timer = null, running = null, gen = 0, dropped = []; // gen changes whenever the feed is replaced or removed, so an older fetch can tell it is out of date; dropped: calendars replaced by the current one
  try { state = { ...state, ...JSON.parse(fs.readFileSync(file(), 'utf8')) }; } catch { /* first run */ }
  const save = () => fs.writeFileSync(file(), JSON.stringify(state));
  const status = () => ({ connected: !!state.url, last: state.last, count: state.count, error: state.error, reminder: state.reminder });

  /** Put the rows in place of the ones this calendar had before. Writes nothing when they are the same: in a synced folder every write can collide with another device's. */
  function store(db, rows) {
    const feed = feedId(state.url), old = ['', ...dropped]; // '' = saved before calendars had a name
    const key = r => JSON.stringify([r.start, r.end, r.title, r.all_day, r.link || '']), marks = old.map(() => '?').join(',');
    const have = db.prepare("SELECT title,start,end,all_day,link FROM events WHERE ext='ics' AND feed=?").all(feed);
    const stale = db.prepare(`SELECT COUNT(*) AS n FROM events WHERE ext='ics' AND feed IN (${marks})`).get(...old).n;
    if (!stale && JSON.stringify(have.map(key).sort()) === JSON.stringify(rows.map(key).sort())) return false;
    db.exec('BEGIN');
    try {
      db.prepare(`DELETE FROM events WHERE ext='ics' AND feed IN (?,${marks})`).run(feed, ...old);
      const ins = db.prepare("INSERT INTO events(title,start,end,all_day,color,reminder,repeat,ext,feed,link) VALUES(?,?,?,?,?,?,'','ics',?,?)");
      for (const r of rows) ins.run(r.title, r.start, r.end, r.all_day, COLOR, state.reminder, feed, r.link);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    return true;
  }
  /** background: started by the timer, not by the user; it waits while another device has the data open. */
  function sync(background = false) {
    if (!state.url || (background && !quiet())) return Promise.resolve(status());
    return running ??= doSync(background).finally(() => { running = null; });
  }
  async function doSync(background) {
    const mine = gen;
    try {
      const res = await fetch(state.url.replace(/^webcal:/i, 'https:'), { signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error('The calendar address answered with error ' + res.status);
      const text = await res.text();
      if (!text.includes('BEGIN:VCALENDAR')) throw new Error('That address is not an iCal calendar feed');
      if (mine !== gen) return status(); // the feed was replaced or removed while we were fetching: drop this result
      const now = Date.now(), rows = expand(parseIcs(text), now - 31 * DAY, now + 400 * DAY).sort((a, b) => Math.abs(rowMs(a.start) - now) - Math.abs(rowMs(b.start) - now)).slice(0, 5000).sort((a, b) => (a.start < b.start ? -1 : a.start > b.start ? 1 : 0)); // if the feed is huge keep what is nearest to today, then back in date order
      if (background && !quiet()) return status(); // another device opened the data while we were fetching
      const changed = use(db => store(db, rows)); dropped = [];
      state.last = new Date().toISOString(); state.count = rows.length; state.error = ''; save();
      if (changed) onChange(); // do not make the app reload every 15 minutes for an identical calendar
    } catch (e) {
      if (mine !== gen) return status();
      state.error = (e && e.name === 'TimeoutError') ? 'The calendar did not answer in time' : String((e && e.message) || e); save();
    }
    return status();
  }
  return {
    status, sync,
    async set(url) {
      url = String(url || '').trim();
      if (!/^(https?|webcal):\/\//i.test(url)) return { ...status(), error: 'Paste the full address, starting with https://' };
      gen++; if (running) await running; // let an older fetch finish (its result is dropped) so the new address really gets fetched
      const prev = { ...state }; state = { ...EMPTY, url, reminder: prev.reminder }; dropped = prev.url && prev.url !== url ? [feedId(prev.url)] : [];
      const s = await sync();
      if (s.error) { gen++; state = prev; dropped = []; save(); return { ...status(), error: s.error }; } // keep the previous setup if the new one fails
      return s;
    },
    /** How many minutes before a Google event the pop-up appears. Applies to events already synced and to future syncs. */
    setReminder(min) {
      if (![-1, 0, 5, 10, 15, 30].includes(min)) return status(); // -1 = no pop-up
      state.reminder = min; save();
      use(db => db.prepare("UPDATE events SET reminder=? WHERE ext='ics' AND feed IN (?,'')").run(min, feedId(state.url)));
      return status();
    },
    remove() {
      use(db => db.prepare("DELETE FROM events WHERE ext='ics' AND feed IN (?,'')").run(feedId(state.url)));
      gen++; state = { ...EMPTY, reminder: state.reminder }; save(); onChange(); return status();
    },
    start() { if (!timer) { setTimeout(() => sync(true), 5000); timer = setInterval(() => sync(true), 15 * 60000); } }, // first sync after startup has settled
  };
}
module.exports = { create, parseIcs, expand };
