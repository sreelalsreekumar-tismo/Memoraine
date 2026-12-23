import { DOMParser, Fragment, type Node } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/core';

/** The one stretch of top-level blocks that differs between two versions: from block `from`, `was` blocks became the blocks `now`. */
function changed(a: readonly Node[], b: readonly Node[]) {
  let from = 0; while (from < a.length && from < b.length && a[from].eq(b[from])) from++;
  let end = 0; while (end < a.length - from && end < b.length - from && a[a.length - 1 - end].eq(b[b.length - 1 - end])) end++;
  return { from, to: a.length - end, now: b.slice(from, b.length - end) };
}
/**
 * The stored page went from `base` to `theirs` while this editor has unsaved typing of its own. Put their change into the editor when it is
 * in another part of the page than the typing. Returns false, changing nothing, when both touched the same part.
 */
export function mergeBlocks(editor: Editor, base: string, theirs: string): boolean {
  const { state, view } = editor;
  const parse = (html: string): Node[] => {
    const el = document.createElement('div'); el.innerHTML = html;
    const out: Node[] = []; DOMParser.fromSchema(state.schema).parse(el).forEach(n => { out.push(n); }); return out;
  };
  const a = parse(base), mine: Node[] = []; state.doc.forEach(n => { mine.push(n); });
  const t = changed(a, parse(theirs)), m = changed(a, mine);
  if (t.from === t.to && !t.now.length) return true; // only the spelling of the HTML differs
  // where their stretch is in the editor now: unchanged before the typing, shifted after it
  const shift = t.to <= m.from ? 0 : t.from >= m.to ? mine.length - a.length : null;
  if (shift === null) return false;
  if (t.from === m.from && t.to === m.to && t.from === t.to && m.now.length) return false; // both added blocks at the same spot
  let pos = 0; for (let i = 0; i < t.from + shift; i++) pos += mine[i].nodeSize;
  let end = pos; for (let i = t.from + shift; i < t.to + shift; i++) end += mine[i].nodeSize;
  view.dispatch(state.tr.replaceWith(pos, end, Fragment.from(t.now)).setMeta('addToHistory', false));
  return true;
}
