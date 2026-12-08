import { useState } from 'react';
import { Page } from '../api';
import type { View } from '../App';
import { Icon } from './Icons';

type Props = { pages: Page[]; view: View; setView: (v: View) => void; newPage: (p: number | null) => void; width?: number };

export default function PageTree(p: Props) {
  const live = p.pages.filter(x => !x.trashed);
  const favs = live.filter(x => x.favorite);
  const roots = live.filter(x => x.parent_id === null || !live.some(y => y.id === x.parent_id));
  return (
    <aside className="tree" style={{ width: p.width }}>
      {favs.length > 0 && <>
        <h2>Favorites</h2>
        {favs.map(f => (
          <div key={f.id} className={'item' + (p.view.kind === 'page' && p.view.id === f.id ? ' active' : '')} onClick={() => p.setView({ kind: 'page', id: f.id })}>
            {f.icon ? <span className="emoji">{f.icon}</span> : <Icon name="star" size={16} />}<span className="label grow">{f.title || 'Untitled'}</span>
          </div>))}
        <div className="hr" />
      </>}
      <h2><span className="grow">Pages</span><span className="plus" title="New page (Ctrl+N)" onClick={() => p.newPage(null)}><Icon name="plus" size={15} /></span></h2>
      {roots.map(x => <Node key={x.id} page={x} all={live} {...p} depth={0} />)}
      {live.length === 0 && <div className="muted pad" style={{ fontSize: 13 }}>No pages yet. Press Ctrl+N to write your first note.</div>}
      <div className="spacer" />
      <div className="hr" />
      <div className={'item' + (p.view.kind === 'trash' ? ' active' : '')} onClick={() => p.setView({ kind: 'trash' })}><Icon name="trash" size={16} /><span className="label">Trash</span></div>
    </aside>
  );
}

function Node({ page, all, depth, ...p }: Props & { page: Page; all: Page[]; depth: number }) {
  const [open, setOpen] = useState(false);
  const kids = all.filter(x => x.parent_id === page.id);
  const active = p.view.kind === 'page' && p.view.id === page.id;
  return (
    <div>
      <div className={'item' + (active ? ' active' : '')} style={{ paddingLeft: 6 + depth * 16 }} onClick={() => p.setView({ kind: 'page', id: page.id })}>
        <span className={'caret' + (open ? ' open' : '')} style={{ visibility: kids.length ? 'visible' : 'hidden' }}
          onClick={e => { e.stopPropagation(); setOpen(!open); }}><Icon name="chevron" size={13} /></span>
        {page.icon ? <span className="emoji">{page.icon}</span> : <Icon name="file" size={16} />}
        <span className="label grow">{page.title || 'Untitled'}</span>
        <span className="plus" title="Add subpage" onClick={e => { e.stopPropagation(); setOpen(true); p.newPage(page.id); }}><Icon name="plus" size={15} /></span>
      </div>
      {open && kids.map(k => <Node key={k.id} page={k} all={all} depth={depth + 1} {...p} />)}
    </div>
  );
}
