import { useEffect } from 'react';

/** Every keyboard shortcut in one place. Used by Settings and by the "?" window. */
export const SHORTCUTS: [string, string][] = [
  ['Ctrl K', 'Search. Type > first to run an action, like "New page" or "Go to Tasks"'],
  ['Ctrl N', 'New page'],
  ['Ctrl D', "Open today's daily note"],
  ['Ctrl 1', 'Home'],
  ['Ctrl 2', 'Tasks'],
  ['Ctrl 3', 'Calendar'],
  ['Ctrl ,', 'Settings'],
  ['Ctrl J', 'Show or hide the Today panel'],
  ['Ctrl Shift T', 'Turn the line you are on into a task (words like tomorrow 5pm !high set the date and priority)'],
  ['Ctrl F', 'Find text in the page you are on (Enter: next, Shift Enter: previous, Esc: close)'],
  ['Ctrl L', 'Add or edit a link in a page (select text first to link it)'],
  ['Ctrl Shift Up / Down', 'Move the block you are in up or down (or drag the dots that appear on its left)'],
  ['Ctrl Shift F', 'Focus mode (Esc to leave)'],
  ['Ctrl /', 'Show this list'],
  ['Ctrl Alt N', 'Quick capture from any program, even when Memoraine is closed'],
  ['/', 'Insert blocks while writing (headings, lists, tables…)'],
  ['> Space', 'Start a toggle list (also Ctrl Alt 7, or the ▸ button on selected text)'],
  ['Drag', 'Drag the edge of the page list or Today panel to resize (double-click resets)'],
];

export function ShortcutList() {
  return (
    <div className="kbds">
      {SHORTCUTS.map(([k, d]) => <span key={k} style={{ display: 'contents' }}><span><span className="kbd">{k}</span></span><span>{d}</span></span>)}
    </div>
  );
}

export default function ShortcutsModal({ close }: { close: () => void }) {
  useEffect(() => {
    const h = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', h); return () => window.removeEventListener('keydown', h);
  }, [close]);
  return (
    <div className="overlay" onClick={close}>
      <div className="modal form" role="dialog" aria-modal="true" aria-label="Keyboard shortcuts" onClick={e => e.stopPropagation()} style={{ maxWidth: 560 }}>
        <h3 style={{ margin: 0 }}>Keyboard shortcuts</h3>
        <ShortcutList />
        <div className="addrow"><span className="spacer" /><button className="btn primary" autoFocus onClick={close}>Close</button></div>
      </div>
    </div>
  );
}
