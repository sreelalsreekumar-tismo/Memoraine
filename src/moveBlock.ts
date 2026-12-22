import { TextSelection } from '@tiptap/pm/state';

/** Move the block the cursor is in one step up or down among its siblings (Ctrl+Shift+Up / Down). Returns false when it cannot move. */
export function moveBlock(editor: any, dir: -1 | 1): boolean {
  const { state, view } = editor, { $from } = state.selection;
  for (let d = $from.depth; d >= 1; d--) {
    const node = $from.node(d), parent = $from.node(d - 1), idx = $from.index(d - 1), pt = parent.type.name;
    const item = node.type.name === 'listItem' || node.type.name === 'taskItem';
    const free = pt === 'doc' || pt === 'blockquote' || (pt === 'toggle' && idx > 0); // a toggle's first child is its heading and stays put
    if (!item && !free) continue;
    const to = idx + dir, min = pt === 'toggle' ? 1 : 0;
    if (to < min || to >= parent.childCount) return true; // already first / last here: nothing to do (and do not drag the whole parent along)
    const sib = parent.child(to), start = $from.before(d), end = start + node.nodeSize, shift = dir < 0 ? -sib.nodeSize : sib.nodeSize;
    const tr = state.tr.delete(start, end).insert(dir < 0 ? start - sib.nodeSize : start + sib.nodeSize, node);
    tr.setSelection(TextSelection.create(tr.doc, $from.pos + shift)).scrollIntoView();
    view.dispatch(tr); return true;
  }
  return false;
}
