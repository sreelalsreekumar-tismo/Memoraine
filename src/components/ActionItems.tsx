import { useState } from 'react';
import { addDays, iso } from '../api';
import { DatePicker } from './Pickers';
import { Icon } from './Icons';

export type ActionItem = { pos: number; text: string };

/** Lets the user turn the open items under an "Action items" heading into real tasks with due dates. */
export default function ActionItemsDialog({ items, onClose, onCreate }: { items: ActionItem[]; onClose: () => void; onCreate: (picked: { pos: number; text: string; due: string }[]) => void }) {
  const [rows, setRows] = useState(items.map(i => ({ ...i, on: true, due: '' })));
  const today = new Date();
  const setAll = (due: string) => setRows(r => r.map(x => ({ ...x, due })));
  const picked = rows.filter(r => r.on);
  return (
    <div className="overlay" onMouseDown={onClose}>
      <div className="modal form actions" onMouseDown={e => e.stopPropagation()}>
        <h3>Create tasks from action items</h3>
        <p className="muted" style={{ margin: 0, fontSize: 13 }}>Each ticked item becomes a task in Tasks. Pick a due date for each, or set them all at once.</p>
        <div className="chips">
          <span className="muted">Set all:</span>
          <button className="btn ghost" onClick={() => setAll(iso(today))}>Today</button>
          <button className="btn ghost" onClick={() => setAll(iso(addDays(today, 1)))}>Tomorrow</button>
          <button className="btn ghost" onClick={() => setAll(iso(addDays(today, 7)))}>Next week</button>
          <button className="btn ghost" onClick={() => setAll('')}>No date</button>
        </div>
        <div className="ai-list">
          {rows.map((r, i) => (
            <div key={r.pos} className="ai-row">
              <input type="checkbox" className="chk" checked={r.on} onChange={e => setRows(rs => rs.map((x, j) => j === i ? { ...x, on: e.target.checked } : x))} />
              <span className="grow ell" title={r.text}>{r.text}</span>
              <DatePicker value={r.due} placeholder="Due date" onChange={v => setRows(rs => rs.map((x, j) => j === i ? { ...x, due: v } : x))} />
            </div>))}
        </div>
        <div className="addrow">
          <span className="spacer" />
          <button className="btn" onClick={onClose}>Cancel</button>
          <button className="btn primary" disabled={!picked.length} onClick={() => onCreate(picked.map(({ pos, text, due }) => ({ pos, text, due })))}>
            <Icon name="tasks" size={15} />Create {picked.length} {picked.length === 1 ? 'task' : 'tasks'}</button>
        </div>
      </div>
    </div>
  );
}
