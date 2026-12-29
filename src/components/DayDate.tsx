/** A date the way a diary prints it: a large day number with the weekday and month beside it. Goes inside an element with the class "daydate". */
export function DayDate({ day }: { day: string }) {
  const d = new Date(day + 'T00:00:00');
  return <><span className="dd-n">{d.getDate()}</span><span><span className="dd-w">{d.toLocaleDateString(undefined, { weekday: 'long' })}</span> {d.toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</span></>;
}
