import { Icon } from './Icons';
import { Logo } from './Logo';
import type { View } from '../App';

type Props = { view: View; setView: (v: View) => void; treeOpen: boolean; toggleTree: () => void; dockOpen: boolean; toggleDock: () => void; openSearch: () => void; enterFocus: () => void; overdue: boolean };

export default function Rail(p: Props) {
  const nav = (k: View['kind'], icon: string, tip: string) => (
    <button className={'rbtn' + (p.view.kind === k ? ' on' : '')} data-tip={tip} aria-label={tip} onClick={() => p.setView({ kind: k } as View)}>
      <Icon name={icon} size={20} />{k === 'tasks' && p.overdue && <i className="badge" />}
    </button>);
  return (
    <nav className="rail">
      <div className="logo" onClick={() => p.setView({ kind: 'home' })} title="Memoraine"><Logo size={34} /></div>
      {nav('home', 'home', 'Home')}
      <button className="rbtn" data-tip="Search  Ctrl+K" aria-label="Search" onClick={p.openSearch}><Icon name="search" size={20} /></button>
      <button className={'rbtn' + (p.treeOpen ? ' on' : '')} data-tip="Pages" aria-label="Pages" onClick={p.toggleTree}><Icon name="pages" size={20} /></button>
      {nav('tasks', 'tasks', 'Tasks')}
      {nav('calendar', 'calendar', 'Calendar')}
      <div className="gap" />
      <button className={'rbtn' + (p.dockOpen ? ' on' : '')} data-tip="Today panel  Ctrl+J" aria-label="Today panel" onClick={p.toggleDock}><Icon name="dock" size={20} /></button>
      <button className="rbtn" data-tip="Focus mode  Ctrl+Shift+F" aria-label="Focus mode" onClick={p.enterFocus}><Icon name="focus" size={20} /></button>
      {nav('settings', 'settings', 'Settings')}
    </nav>
  );
}
