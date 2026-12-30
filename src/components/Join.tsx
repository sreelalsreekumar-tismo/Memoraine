import type { Ev } from '../api';

/** Opens the online meeting of an event in the normal browser, where you are signed in and the camera works. */
export const Join = ({ ev, long }: { ev: Partial<Ev>; long?: boolean }) =>
  <a className="btn primary join" href={ev.link} target="_blank" rel="noreferrer" title="Opens in your browser" aria-label={'Join ' + ev.title} onClick={e => e.stopPropagation()}>{long ? 'Join meeting' : 'Join'}</a>;
