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
