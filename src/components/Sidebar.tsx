import { useState } from 'react';
import { Page } from '../api';
import type { View } from '../App';
import { Icon } from './Icons';

type Props = { pages: Page[]; view: View; setView: (v: View) => void; newPage: (p: number | null) => void; reload: () => void; openSearch: () => void; dark: boolean; toggleDark: () => void; collapsed: boolean; toggleSidebar: () => void };

export default function Sidebar(p: Props) {
  const live = p.pages.filter(x => !x.trashed);
  const favs = live.filter(x => x.favorite);
  const nav = (k: View['kind'], icon: string, label: string) => (
    <div className={'item' + (p.view.kind === k ? ' active' : '')} onClick={() => p.setView({ kind: k } as View)}>
      <Icon name={icon} /><span className="label">{label}</span>
    </div>
  );
  return (
    <aside className={p.collapsed ? 'collapsed' : ''}>
      <div className="brand">
        <div className="logo">M</div><span className="grow">Memoraine</span>
        <button className="iconbtn" title="Hide sidebar" onClick={p.toggleSidebar}><Icon name="sidebar" /></button>
      </div>
      <div className="searchbox" onClick={p.openSearch}><Icon name="search" size={16} /> Search <span className="kbd">Ctrl K</span></div>
      {nav('home', 'home', 'Home')}
      {nav('tasks', 'tasks', 'Tasks')}
      {nav('calendar', 'calendar', 'Calendar')}
      {favs.length > 0 && <>
        <div className="section">Favorites</div>
        {favs.map(f => <PageItem key={f.id} page={f} active={p.view.kind === 'page' && p.view.id === f.id} onOpen={() => p.setView({ kind: 'page', id: f.id })} />)}
      </>}
      <div className="section"><span className="grow">Pages</span><span className="plus" title="New page (Ctrl+N)" onClick={() => p.newPage(null)}><Icon name="plus" size={15} /></span></div>
      {live.filter(x => x.parent_id === null || !live.some(y => y.id === x.parent_id)).map(x =>
        <Node key={x.id} page={x} all={live} {...p} depth={0} />)}
      {live.length === 0 && <div className="muted pad" style={{ fontSize: 13 }}>No pages yet. Press Ctrl+N.</div>}
      <div className="spacer" />
      {nav('trash', 'trash', 'Trash')}
      <div className="item" onClick={p.toggleDark}><Icon name={p.dark ? 'sun' : 'moon'} /><span className="label">{p.dark ? 'Light mode' : 'Dark mode'}</span></div>
    </aside>
  );
}

function PageItem({ page, active, onOpen }: { page: Page; active: boolean; onOpen: () => void }) {
  return (
    <div className={'item' + (active ? ' active' : '')} onClick={onOpen}>
      {page.icon ? <span className="emoji">{page.icon}</span> : <Icon name="file" />}
      <span className="label grow">{page.title || 'Untitled'}</span>
    </div>
  );
}

function Node({ page, all, depth, ...p }: Props & { page: Page; all: Page[]; depth: number }) {
  const [open, setOpen] = useState(false);
  const kids = all.filter(x => x.parent_id === page.id);
  const active = p.view.kind === 'page' && p.view.id === page.id;
  return (
    <div>
      <div className={'item' + (active ? ' active' : '')} style={{ paddingLeft: 6 + depth * 16 }}
        onClick={() => p.setView({ kind: 'page', id: page.id })}>
        <span className={'caret' + (open ? ' open' : '')} style={{ visibility: kids.length ? 'visible' : 'hidden' }}
          onClick={e => { e.stopPropagation(); setOpen(!open); }}><Icon name="chevron" size={13} /></span>
        {page.icon ? <span className="emoji">{page.icon}</span> : <Icon name="file" />}
        <span className="label grow">{page.title || 'Untitled'}</span>
        <span className="plus" title="Add subpage" onClick={e => { e.stopPropagation(); setOpen(true); p.newPage(page.id); }}><Icon name="plus" size={15} /></span>
      </div>
      {open && kids.map(k => <Node key={k.id} page={k} all={all} depth={depth + 1} {...p} />)}
    </div>
  );
}
