// The link to join an online meeting, as calendars write it. Only addresses of the known meeting services count, so a button can never open something else that stands in an invitation.
const SERVICES = [
  /^https:\/\/meet\.google\.com\/(?:[a-z]{3,4}-[a-z]{4}-[a-z]{3,4}|lookup\/[\w-]+)(?=[/?#]|$)/i,
  /^https:\/\/(?:[\w-]+\.)*zoom(?:\.us|gov\.com|\.com)\/(?:j|my|w|s|wc)\/[^/]/i,
  /^https:\/\/teams\.(?:microsoft\.com|live\.com|cloud\.microsoft)\/(?:l\/meetup-join|meet)\/./i,
  /^https:\/\/(?:[\w-]+\.)+webex\.com\/./i,
];
const isMeeting = url => typeof url === 'string' && url.length < 2000 && !/[\s"'<>\\]/.test(url) && SERVICES.some(re => re.test(url));
/** The first meeting link in these texts ('' = none). A description can be HTML, where & is written as &amp;. */
function meetingLink(...texts) {
  for (const t of texts) for (const m of String(t || '').replace(/&amp;/gi, '&').match(/https:\/\/[^\s"'<>\\]+/gi) || []) { const url = m.replace(/[).,;:!\]]+$/, ''); if (isMeeting(url)) return url; }
  return '';
}
module.exports = { isMeeting, meetingLink };
