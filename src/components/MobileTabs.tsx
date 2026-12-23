import { Icon } from './Icons';
import type { View } from '../App';

/** The phone's bottom bar: the same places as the desktop side bar. */
export default function MobileTabs({ view, setView, openSearch, overdue }: { view: View; setView: (v: View) => void; openSearch: () => void; overdue: boolean }) {
  const tab = (icon: string, label: string, on: boolean, click: () => void, badge = false) => (
    <button key={label} className={'mtab' + (on ? ' on' : '')} aria-label={label} aria-current={on ? 'page' : undefined} onClick={click}>
      <Icon name={icon} size={22} />{badge && <i className="badge" />}<span>{label}</span>
    </button>);
  return (
    <nav className="tabbar" aria-label="Main">
      {tab('home', 'Home', view.kind === 'home', () => setView({ kind: 'home' }))}
      {tab('pages', 'Pages', view.kind === 'pages' || view.kind === 'page' || view.kind === 'trash', () => setView({ kind: 'pages' }))}
      {tab('tasks', 'Tasks', view.kind === 'tasks', () => setView({ kind: 'tasks' }), overdue)}
      {tab('calendar', 'Calendar', view.kind === 'calendar', () => setView({ kind: 'calendar' }))}
      {tab('search', 'Search', false, openSearch)}
      {tab('settings', 'Settings', view.kind === 'settings', () => setView({ kind: 'settings' }))}
    </nav>);
}
