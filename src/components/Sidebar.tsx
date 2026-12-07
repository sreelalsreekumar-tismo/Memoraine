import { useState } from 'react';
import { db, Page } from '../api';
import type { View } from '../App';

type Props = { pages: Page[]; view: View; setView: (v: View) => void; newPage: (p: number | null) => void; reload: () => void; openSearch: () => void; dark: boolean; toggleDark: () => void };

export default function Sidebar(p: Props) {
  const live = p.pages.filter(x => !x.trashed);
  const favs = live.filter(x => x.favorite);
  const nav = (k: View['kind'], label: string) => (
    <div className={'item' + (p.view.kind === k ? ' active' : '')} onClick={() => p.setView({ kind: k } as View)}>{label}</div>
  );
  return (
    <aside>
      <div className="brand">🧠 Memoraine</div>
      <div className="item" onClick={p.openSearch}>🔍 Search <span className="kbd">Ctrl+K</span></div>
      {nav('home', '🏠 Home')}
      {nav('tasks', '✅ Tasks')}
      {nav('calendar', '📅 Calendar')}
      {favs.length > 0 && <><div className="section">Favorites</div>
        {favs.map(f => <div key={f.id} className="item" onClick={() => p.setView({ kind: 'page', id: f.id })}>{f.icon || '📄'} {f.title || 'Untitled'}</div>)}</>}
      <div className="section">Pages <span className="plus" onClick={() => p.newPage(null)}>＋</span></div>
      <div className="tree">
        {live.filter(x => x.parent_id === null || !live.some(y => y.id === x.parent_id)).map(x =>
          <Node key={x.id} page={x} all={live} {...p} depth={0} />)}
      </div>
      <div className="spacer" />
      {nav('trash', '🗑 Trash')}
      <div className="item" onClick={p.toggleDark}>{p.dark ? '☀️ Light mode' : '🌙 Dark mode'}</div>
    </aside>
  );
}

function Node({ page, all, depth, ...p }: Props & { page: Page; all: Page[]; depth: number }) {
  const [open, setOpen] = useState(false);
  const kids = all.filter(x => x.parent_id === page.id);
  const active = p.view.kind === 'page' && p.view.id === page.id;
  return (
    <div>
      <div className={'item' + (active ? ' active' : '')} style={{ paddingLeft: 8 + depth * 14 }}
        onClick={() => p.setView({ kind: 'page', id: page.id })}>
        <span className="caret" onClick={e => { e.stopPropagation(); setOpen(!open); }}>{kids.length ? (open ? '▾' : '▸') : '·'}</span>
        <span className="grow">{page.icon || '📄'} {page.title || 'Untitled'}</span>
        <span className="plus" title="Add subpage" onClick={e => { e.stopPropagation(); setOpen(true); p.newPage(page.id); }}>＋</span>
      </div>
      {open && kids.map(k => <Node key={k.id} page={k} all={all} depth={depth + 1} {...p} />)}
    </div>
  );
}
void db;
