// The small settings the main process itself needs (the screens keep their look-and-feel choices in localStorage). The Claude helper changes the reminder ones too.
const fs = require('fs');
const { TASK_LEADS, DAY_TIMES, BRIEF_TIMES } = require('./reminders.cjs');

const DEFAULTS = { popups: true, taskLead: 10, taskDayTime: '09:00', appTheme: 'system', dailyBrief: true, briefTime: '08:30', lastBrief: '', snoozed: [] };
const CHOICES = { taskLead: TASK_LEADS, taskDayTime: DAY_TIMES, briefTime: BRIEF_TIMES }; // only what Settings offers

function load(file) { try { return { ...DEFAULTS, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch { return { ...DEFAULTS }; } }
/** Change some settings; a value that is not offered is left out. Written next to the file and then put in its place, so another program never reads half a file. */
function save(file, patch) {
  const ok = Object.fromEntries(Object.entries(patch).filter(([k, v]) => v !== undefined && (!CHOICES[k] || CHOICES[k].includes(v))));
  for (const k of ['popups', 'dailyBrief']) if (k in ok) ok[k] = !!ok[k];
  const s = { ...load(file), ...ok }, next = `${file}.${process.pid}.new`;
  fs.writeFileSync(next, JSON.stringify(s));
  try { fs.renameSync(next, file); } catch { fs.writeFileSync(file, JSON.stringify(s)); fs.rmSync(next, { force: true }); } // someone is reading it at this moment
  return s;
}
module.exports = { load, save, CHOICES, DEFAULTS };
