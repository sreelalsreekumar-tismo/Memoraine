import { Icon } from './Icons';
import { Logo } from './Logo';
import type { View } from '../App';

type Props = { view: View; setView: (v: View) => void; treeOpen: boolean; toggleTree: () => void; dockOpen: boolean; toggleDock: () => void; openSearch: () => void; enterFocus: () => void; openKeys: () => void; labels: boolean; overdue: boolean };

export default function Rail(p: Props) {
  // each button: icon, tooltip (with its shortcut) and a short visible label
  const btn = (icon: string, tip: string, label: string, on: boolean, click: () => void, badge = false, toggle = false) => (
    <button className={'rbtn' + (on ? ' on' : '') + (toggle ? ' toggle' : '')} data-tip={tip} aria-label={label} aria-pressed={on} onClick={click}>
      <Icon name={icon} size={20} />{badge && <i className="badge" />}{p.labels && <span className="rlabel">{label}</span>}
    </button>);
  const nav = (k: View['kind'], icon: string, label: string, tip: string) => btn(icon, tip, label, p.view.kind === k, () => p.setView({ kind: k } as View), k === 'tasks' && p.overdue);
  return (
    <nav className={'rail' + (p.labels ? ' labels' : '')} aria-label="Main">
      <div className="logo" onClick={() => p.setView({ kind: 'home' })} title="Memoraine"><Logo size={34} /></div>
      {nav('home', 'home', 'Home', 'Home  Ctrl+1')}
      {btn('search', 'Search and actions  Ctrl+K', 'Search', false, p.openSearch)}
      {btn('pages', 'Show or hide the page list', 'Pages', p.treeOpen, p.toggleTree, false, true)}
      {nav('tasks', 'tasks', 'Tasks', 'Tasks  Ctrl+2')}
      {nav('calendar', 'calendar', 'Calendar', 'Calendar  Ctrl+3')}
      <div className="gap" />
      {btn('dock', 'Today panel  Ctrl+J', 'Today', p.dockOpen, p.toggleDock, false, true)}
      {btn('focus', 'Focus mode  Ctrl+Shift+F', 'Focus', false, p.enterFocus)}
      <button className="rbtn" data-tip="Keyboard shortcuts  Ctrl+/" aria-label="Keyboard shortcuts" onClick={p.openKeys}><span className="rq" aria-hidden="true">?</span>{p.labels && <span className="rlabel">Keys</span>}</button>
      {nav('settings', 'settings', 'Settings', 'Settings  Ctrl+,')}
    </nav>
  );
}
