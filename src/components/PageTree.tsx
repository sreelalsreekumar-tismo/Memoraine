import { useState } from 'react';
import { Page, Section, addSection, renameSection, setSectionOpen, deleteSection, movePageToSection } from '../api';
import Confirm from './Confirm';
import { Popover } from './Pickers';
import type { View } from '../App';
import { Icon } from './Icons';

type Props = { pages: Page[]; sections: Section[]; reload: () => void; view: View; setView: (v: View) => void; newPage: (p: number | null, section?: number | null) => void; width?: number };

/** A small icon button that is reachable with Tab, announced by screen readers, and works with Enter or Space. */
function Act({ label, onClick, children }: { label: string; onClick: (e: React.SyntheticEvent<HTMLElement>) => void; children: React.ReactNode }) {
  return <span className="plus" role="button" tabIndex={0} aria-label={label} title={label} onClick={e => { e.stopPropagation(); onClick(e); }}
    onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onClick(e); } }}>{children}</span>;
}

export default function PageTree(p: Props) {
  const live = p.pages.filter(x => !x.trashed);
  const favs = live.filter(x => x.favorite);
  const roots = live.filter(x => x.parent_id === null || !live.some(y => y.id === x.parent_id));
  const known = new Set(p.sections.map(s => s.id));
  const loose = roots.filter(x => !x.section_id || !known.has(x.section_id)); // no section, or its section is gone
  const [naming, setNaming] = useState<number | 'new' | null>(null); // section whose name is being typed
  const [removing, setRemoving] = useState<Section | null>(null);
  const [dropOn, setDropOn] = useState<number | 'none' | null>(null);
  const drop = async (e: React.DragEvent, section: number | null) => {
    e.preventDefault(); setDropOn(null);
    const id = Number(e.dataTransfer.getData('text/page')); if (!id) return;
    await movePageToSection(id, section); p.reload();
  };
  const over = (e: React.DragEvent, key: number | 'none') => { if (e.dataTransfer.types.includes('text/page')) { e.preventDefault(); setDropOn(key); } };
  const commit = async (s: Section | null, name: string) => {
    setNaming(null);
    if (s) await renameSection(s.id, name); else if (name.trim()) await addSection(name);
    p.reload();
  };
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
      {p.sections.map(s => {
        const mine = roots.filter(x => x.section_id === s.id);
        return (
          <div key={s.id} className={'section' + (dropOn === s.id ? ' drop' : '')} data-section={s.name}>
            <div className="shead" role="button" tabIndex={0} aria-expanded={!!s.open} aria-label={s.name + ' section'} onDragOver={e => over(e, s.id)} onDragLeave={() => setDropOn(null)} onDrop={e => drop(e, s.id)}
              onKeyDown={e => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); setSectionOpen(s.id, !s.open).then(p.reload); } }}
              onClick={() => naming !== s.id && setSectionOpen(s.id, !s.open).then(p.reload)}>
              <span className={'caret' + (s.open ? ' open' : '')}><Icon name="chevron" size={13} /></span>
              {naming === s.id
                ? <input className="sname" autoFocus defaultValue={s.name} onClick={e => e.stopPropagation()} onBlur={e => commit(s, e.target.value)}
                    onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = s.name; e.currentTarget.blur(); } }} />
                : <span className="grow slabel">{s.name}</span>}
              <span className="count">{mine.length || ''}</span>
              <Act label="Rename section" onClick={e => { setNaming(s.id); }}><Icon name="edit" size={14} /></Act>
              <Act label="Delete section" onClick={e => { setRemoving(s); }}><Icon name="trash" size={14} /></Act>
              <Act label="New page in this section" onClick={e => { if (!s.open) setSectionOpen(s.id, true); p.newPage(null, s.id); }}><Icon name="plus" size={15} /></Act>
            </div>
            {!!s.open && (mine.length ? mine.map(x => <Node key={x.id} page={x} all={live} {...p} depth={1} />)
              : <div className="muted sempty">Empty. Drag a page here or press +</div>)}
          </div>);
      })}
      {naming === 'new' && <div className="shead"><span className="caret"><Icon name="chevron" size={13} /></span>
        <input className="sname" autoFocus placeholder="Section name, e.g. Study" onBlur={e => commit(null, e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); if (e.key === 'Escape') { e.currentTarget.value = ''; e.currentTarget.blur(); } }} /></div>}
      <h2 onDragOver={e => p.sections.length && over(e, 'none')} onDragLeave={() => setDropOn(null)} onDrop={e => drop(e, null)} className={dropOn === 'none' ? 'drop' : ''}>
        <span className="grow">Pages</span>
        <Act label="New section" onClick={() => setNaming('new')}><Icon name="folder" size={15} /></Act>
        <Act label="New page (Ctrl+N)" onClick={() => p.newPage(null)}><Icon name="plus" size={15} /></Act></h2>
      <div className={'looseZone' + (dropOn === 'none' ? ' drop' : '')} onDragOver={e => over(e, 'none')} onDragLeave={() => setDropOn(null)} onDrop={e => drop(e, null)}>
        {loose.map(x => <Node key={x.id} page={x} all={live} {...p} depth={0} />)}
        {loose.length === 0 && p.sections.length > 0 && <div className="muted sempty">Drag a page here, or use its folder button, to take it out of a section.</div>}
      </div>
      {removing && <Confirm title={'Delete section "' + removing.name + '"?'} message="Its pages are kept. They move back to the Pages list." confirmLabel="Delete section"
        onCancel={() => setRemoving(null)} onConfirm={async () => { await deleteSection(removing.id); setRemoving(null); p.reload(); }} />}
      {live.length === 0 && <div className="muted pad" style={{ fontSize: 13 }}>{(window as any).__mobile ? 'No pages yet. Tap + to write your first note.' : 'No pages yet. Press Ctrl+N to write your first note.'}</div>}
      <div className="spacer" />
      <div className="hr" />
      <div className={'item' + (p.view.kind === 'trash' ? ' active' : '')} onClick={() => p.setView({ kind: 'trash' })}><Icon name="trash" size={16} /><span className="label">Trash</span></div>
    </aside>
  );
}

function Node({ page, all, depth, ...p }: Props & { page: Page; all: Page[]; depth: number }) {
  const [open, setOpen] = useState(false);
  const [moveEl, setMoveEl] = useState<HTMLElement | null>(null); // anchor of the "Move to" menu
  const canMove = page.parent_id == null && p.sections.length > 0; // only top-level pages can be filed in a section
  const moveTo = async (section: number | null) => { setMoveEl(null); if ((page.section_id ?? null) !== section) { await movePageToSection(page.id, section); p.reload(); } };
  const kids = all.filter(x => x.parent_id === page.id);
  const active = p.view.kind === 'page' && p.view.id === page.id;
  return (
    <div>
      <div className={'item' + (active ? ' active' : '')} style={{ paddingLeft: 6 + depth * 16 }} draggable={depth === 0 || !!page.section_id}
        tabIndex={0} aria-current={active ? 'page' : undefined} aria-label={page.title || 'Untitled'}
        onKeyDown={e => { if (e.target === e.currentTarget && e.key === 'Enter') p.setView({ kind: 'page', id: page.id }); }}
        onDragStart={e => e.dataTransfer.setData('text/page', String(page.id))} onClick={() => p.setView({ kind: 'page', id: page.id })}>
        <span className={'caret' + (open ? ' open' : '')} style={{ visibility: kids.length ? 'visible' : 'hidden' }}
          role="button" aria-expanded={open} aria-label={open ? 'Collapse subpages' : 'Expand subpages'} tabIndex={kids.length ? 0 : -1}
          onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); setOpen(!open); } }}
          onClick={e => { e.stopPropagation(); setOpen(!open); }}><Icon name="chevron" size={13} /></span>
        {page.icon ? <span className="emoji">{page.icon}</span> : <Icon name="file" size={16} />}
        <span className="label grow">{page.title || 'Untitled'}</span>
        {canMove && <Act label="Move to a section" onClick={e => { setMoveEl(e.currentTarget); }}><Icon name="folder" size={14} /></Act>}
        <Act label="Add subpage" onClick={e => { setOpen(true); p.newPage(page.id); }}><Icon name="plus" size={15} /></Act>
      </div>
      {moveEl && <Popover anchor={moveEl} onClose={() => setMoveEl(null)}>
        <div className="daymenu">
          <div className="dm-head">Move to</div>
          <div className="mopt" onClick={() => moveTo(null)}>{page.section_id ? '' : '✓ '}Pages (no section)</div>
          {p.sections.map(s => <div key={s.id} className="mopt" onClick={() => moveTo(s.id)}>{page.section_id === s.id ? '✓ ' : ''}{s.name}</div>)}
        </div>
      </Popover>}
      {open && kids.map(k => <Node key={k.id} page={k} all={all} depth={depth + 1} {...p} />)}
    </div>
  );
}
