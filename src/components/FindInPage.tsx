import { useEffect, useRef, useState } from 'react';
import { Extension } from '@tiptap/core';
import { Plugin, PluginKey } from '@tiptap/pm/state';
import { Decoration, DecorationSet } from '@tiptap/pm/view';

import { findHits, Hit } from '../find';
export type { Hit };
type FindState = { q: string; current: number; hits: Hit[]; deco: DecorationSet };
export const findKey = new PluginKey<FindState>('findInPage');

const build = (doc: any, q: string, current: number): FindState => {
  const hits = findHits(doc, q), cur = hits.length ? ((current % hits.length) + hits.length) % hits.length : 0;
  return { q, current: cur, hits, deco: DecorationSet.create(doc, hits.map((h, i) => Decoration.inline(h.from, h.to, { class: i === cur ? 'find-hit find-current' : 'find-hit' }))) };
};

/** Highlights search matches in the open page. Driven with tr.setMeta(findKey, { q, current }). */
export const FindExtension = Extension.create({
  name: 'findInPage',
  addProseMirrorPlugins() {
    return [new Plugin<FindState>({
      key: findKey,
      state: {
        init: (_c, { doc }) => build(doc, '', 0),
        apply(tr, old) {
          const m = tr.getMeta(findKey);
          if (m) return build(tr.doc, m.q, m.current);
          return tr.docChanged && old.q ? build(tr.doc, old.q, old.current) : old;
        },
      },
      props: { decorations: s => findKey.getState(s)?.deco },
    })];
  },
});

/** The small search bar at the top right of a page (Ctrl+F). Enter goes to the next match, Shift+Enter to the previous, Esc closes. */
export default function FindBar({ editor, close }: { editor: any; close: () => void }) {
  const [q, setQ] = useState(''), [cur, setCur] = useState(0), [count, setCount] = useState(0), input = useRef<HTMLInputElement>(null);
  useEffect(() => { input.current?.focus(); input.current?.select(); }, []);
  const run = (query: string, current: number) => {
    editor.view.dispatch(editor.state.tr.setMeta(findKey, { q: query, current }));
    const s = findKey.getState(editor.state)!; setCount(s.hits.length); setCur(s.current);
    requestAnimationFrame(() => editor.view.dom.querySelector('.find-current')?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };
  useEffect(() => () => { try { editor.view.dispatch(editor.state.tr.setMeta(findKey, { q: '', current: 0 })); } catch { /* editor already gone */ } }, [editor]);
  const step = (d: number) => run(q, cur + d);
  return (
    <div className="findwrap"><div className="findbar" role="search" aria-label="Find in page">
      <input ref={input} aria-label="Find in page" placeholder="Find in page" value={q} onChange={e => { setQ(e.target.value); run(e.target.value, 0); }}
        onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); step(e.shiftKey ? -1 : 1); } else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); } }} />
      <span className="muted small find-count">{q ? (count ? `${cur + 1} of ${count}` : 'No matches') : ''}</span>
      <button className="iconbtn" title="Previous (Shift+Enter)" aria-label="Previous match" disabled={!count} onClick={() => step(-1)}>↑</button>
      <button className="iconbtn" title="Next (Enter)" aria-label="Next match" disabled={!count} onClick={() => step(1)}>↓</button>
      <button className="iconbtn" title="Close (Esc)" aria-label="Close find" onClick={close}>✕</button>
    </div></div>
  );
}
