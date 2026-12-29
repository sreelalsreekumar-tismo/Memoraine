/** The tear-off leaf of a day calendar beside a form: the day it is about, large, and the time under it. It repeats what the form says, so screen readers skip it. */
export function Leaf({ day, time, end }: { day: string; time?: string; end?: string }) {
  const d = day ? new Date(day + 'T00:00:00') : null;
  return (
    <div className="leaf" aria-hidden="true">
      <div className="lf-day">{d ? d.toLocaleDateString(undefined, { weekday: 'long' }) : 'No date'}</div>
      <div className="lf-body"><b>{d ? d.getDate() : '–'}</b><span>{d ? d.toLocaleDateString(undefined, { month: 'long' }) : 'any day'}</span>
        {d && time && <><i /><strong>{time}</strong>{end && <span>to {end}</span>}</>}</div>
    </div>);
}
