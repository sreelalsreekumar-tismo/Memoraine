const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Body of a meeting-notes page (everything below the title). */
export function meetingBody(d: Date = new Date()): string {
  const date = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `<p><strong>Date:</strong> ${esc(date)} &nbsp;·&nbsp; <strong>Time:</strong> </p>`
    + '<h2>Attendees</h2><ul><li><p></p></li></ul>'
    + '<h2>Agenda</h2><ol><li><p></p></li></ol>'
    + '<h2>Notes</h2><p></p>'
    + '<h2>Action items</h2><ul data-type="taskList"><li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p></p></div></li></ul>';
}
export const meetingTitle = (d: Date = new Date()) =>
  `Meeting · ${d.toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' })}`;

export type Template = { id: number | string; name: string; icon: string; content: string; builtIn?: boolean };
const li = (t = '') => `<li><p>${t}</p></li>`;
const todo = (t = '') => `<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>${t}</p></div></li>`;
/** Ready-made pages offered next to the user's own templates. */
export const STARTERS: Template[] = [
  { id: 'weekly', name: 'Weekly review', icon: '🗓️', builtIn: true, content: '<h2>Wins this week</h2><ul>' + li() + '</ul><h2>What slipped</h2><ul>' + li() + '</ul><h2>Lessons</h2><p></p><h2>Next week</h2><ul data-type="taskList">' + todo() + '</ul>' },
  { id: 'project', name: 'Project plan', icon: '🚀', builtIn: true, content: '<h2>Goal</h2><p></p><h2>Why it matters</h2><p></p><h2>Milestones</h2><ul data-type="taskList">' + todo('Kick-off') + todo('First version') + todo('Review') + '</ul><h2>Risks</h2><ul>' + li() + '</ul><h2>Notes</h2><p></p>' },
  { id: 'bug', name: 'Bug report', icon: '🐞', builtIn: true, content: '<h2>What happened</h2><p></p><h2>What I expected</h2><p></p><h2>Steps to reproduce</h2><ol>' + li() + '</ol><h2>Environment</h2><p></p><h2>Fix</h2><ul data-type="taskList">' + todo() + '</ul>' },
];
