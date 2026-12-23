import { useEffect, useRef, useState } from 'react';
import { db } from '../api';
import { imageToDataUrl } from '../images';
import { normTag, parseTags, joinTags, MAX_TAGS } from '../tags';
import type { Template } from '../templates';
import { STARTERS } from '../templates';

export const COVERS: [string, string][] = [
  ['sunrise', 'linear-gradient(120deg,#f6d365,#fda085)'], ['ocean', 'linear-gradient(120deg,#84fab0,#8fd3f4)'], ['lavender', 'linear-gradient(120deg,#a18cd1,#fbc2eb)'],
  ['forest', 'linear-gradient(120deg,#5a8f7b,#a8c0a0)'], ['dusk', 'linear-gradient(120deg,#355c7d,#c06c84)'], ['slate', 'linear-gradient(120deg,#485563,#29323c)'],
  ['sand', 'linear-gradient(120deg,#e6dccb,#c9b79c)'], ['rose', 'linear-gradient(120deg,#ff9a9e,#fecfef)'],
];
/** The CSS background for a stored cover: "grad:name" or a picture (data: address). */
export const coverCss = (c?: string | null) => {
  if (!c) return ''; if (c.startsWith('grad:')) return COVERS.find(x => x[0] === c.slice(5))?.[1] ?? '';
  return c.startsWith('data:image/') ? `center / cover no-repeat url("${c}")` : '';
};

/** The band at the top of a page, with Change / Remove while the mouse is over it. */
export function Cover({ cover, onChange }: { cover: string; onChange: (c: string) => void }) {
  const [pick, setPick] = useState(false), file = useRef<HTMLInputElement>(null);
  const css = coverCss(cover);
  useEffect(() => { if (!pick) return; const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setPick(false); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, [pick]);
  return (
    <div className="cover-area">
      {css && <div className="cover" style={{ background: css }} aria-label="Page cover">
        <div className="cover-btns"><button className="btn" onClick={() => setPick(p => !p)}>Change cover</button><button className="btn" onClick={() => onChange('')}>Remove</button></div>
      </div>}
      {!css && <button className="btn ghost cover-add" onClick={() => setPick(p => !p)}>＋ Add cover</button>}
      {pick && <>
        <div className="emoji-back" onClick={() => setPick(false)} />
        <div className="cover-pop" role="dialog" aria-label="Choose a cover">
          <div className="cover-grid">{COVERS.map(([n, bg]) => <button key={n} title={n} aria-label={'Cover ' + n} className={cover === 'grad:' + n ? 'on' : ''} style={{ background: bg }} onClick={() => { onChange('grad:' + n); setPick(false); }} />)}</div>
          <button className="btn" onClick={() => file.current?.click()}>Upload a picture…</button>
          <input ref={file} type="file" accept="image/*" hidden onChange={async e => {
            const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
            const src = await imageToDataUrl(f); if (!src) { db.toast({ title: 'Image is too large', sub: 'Please use a picture under 6 MB', icon: '🖼️' }); return; }
            onChange(src); setPick(false);
          }} />
        </div>
      </>}
    </div>
  );
}

/** Tag chips under a page's title, with a box to add one (Enter or comma). */
export function TagBar({ tags, onChange }: { tags: string; onChange: (stored: string) => void }) {
  const list = parseTags(tags), [text, setText] = useState('');
  const add = (raw: string) => { const next = joinTags([...list, ...raw.split(',')]); if (next !== tags) onChange(next); setText(''); };
  return (
    <div className="tagbar" aria-label="Tags">
      {list.map(t => <span key={t} className="tagchip">#{t}<button aria-label={'Remove tag ' + t} title="Remove" onClick={() => onChange(joinTags(list.filter(x => x !== t)))}>×</button></span>)}
      {list.length < MAX_TAGS && <input className="taginput" aria-label="Add tag" placeholder={list.length ? '+ tag' : '+ Add tag'} value={text} onChange={e => { if (e.target.value.includes(',')) add(e.target.value); else setText(e.target.value); }}
        onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { e.preventDefault(); add(text); } else if (e.key === 'Backspace' && !text && list.length) onChange(joinTags(list.slice(0, -1))); }} onBlur={() => text.trim() && add(text)} />}
    </div>
  );
}

/** Pick a ready-made layout (yours, or one of the starters) for a new page. */
export function TemplatePicker({ onUse, close }: { onUse: (t: Template) => void; close: () => void }) {
  const [mine, setMine] = useState<Template[]>([]);
  const load = () => db.all('SELECT id,name,icon,content FROM templates ORDER BY id DESC').then(r => setMine(r as Template[]));
  useEffect(() => { load(); const k = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const row = (t: Template) => (
    <div key={String(t.id)} className="tpl-row" onClick={() => onUse(t)} role="button" tabIndex={0} onKeyDown={e => e.key === 'Enter' && onUse(t)}>
      <span className="emoji">{t.icon || '📄'}</span><span className="grow"><b>{t.name}</b>{t.builtIn && <span className="muted"> · starter</span>}</span>
      {!t.builtIn && <button className="btn ghost danger" aria-label={'Delete template ' + t.name} onClick={async e => { e.stopPropagation(); await db.run('DELETE FROM templates WHERE id=?', [t.id]); load(); }}>Delete</button>}
    </div>);
  return (
    <div className="overlay" onMouseDown={close}>
      <div className="modal form tpl" role="dialog" aria-label="New page from template" onMouseDown={e => e.stopPropagation()}>
        <h3>New page from a template</h3>
        {mine.length > 0 && <><div className="muted small">Your templates</div>{mine.map(row)}</>}
        <div className="muted small">Starters</div>{STARTERS.map(row)}
        <p className="muted small" style={{ margin: 0 }}>To make your own, open any page and choose Save as template.</p>
        <div className="addrow"><span className="spacer" /><button className="btn" onClick={close}>Cancel</button></div>
      </div>
    </div>
  );
}
