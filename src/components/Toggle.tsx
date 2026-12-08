import { Node, mergeAttributes } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, NodeViewProps } from '@tiptap/react';

/** Collapsible "toggle list" block: the first paragraph is the heading, everything after it folds away. */
function ToggleView({ node, updateAttributes }: NodeViewProps) {
  const open = !!node.attrs.open;
  return (
    <NodeViewWrapper className={'toggle' + (open ? ' open' : '')}>
      <button type="button" className="toggle-btn" contentEditable={false} aria-label={open ? 'Collapse' : 'Expand'} aria-expanded={open}
        onMouseDown={e => e.preventDefault()} onClick={() => updateAttributes({ open: !open })}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
      </button>
      <div className="toggle-main">
        <NodeViewContent className="toggle-content" />
        {open && node.childCount === 1 && <div className="toggle-hint" contentEditable={false}>Empty toggle. Press Enter to add content inside.</div>}
      </div>
    </NodeViewWrapper>
  );
}

export const Toggle = Node.create({
  name: 'toggle',
  group: 'block',
  content: 'paragraph block*',
  defining: true,
  addAttributes() {
    return { open: { default: true, parseHTML: el => el.getAttribute('data-open') !== 'false', renderHTML: a => ({ 'data-open': String(!!a.open) }) } };
  },
  parseHTML() { return [{ tag: 'div[data-toggle]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes({ 'data-toggle': '' }, HTMLAttributes), 0]; },
  addNodeView() { return ReactNodeViewRenderer(ToggleView); },
  addKeyboardShortcuts() {
    return {
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection; if (!empty) return false;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name !== 'toggle') continue;
          const t = $from.node(d), inSummary = $from.index(d) === 0 && $from.depth === d + 1;
          if (inSummary && !t.attrs.open) { // Enter on a closed toggle: open it so the new line is visible
            editor.commands.command(({ tr }) => { tr.setNodeMarkup($from.before(d), undefined, { ...t.attrs, open: true }); return true; });
            return false;
          }
          // Enter on an empty last line inside the toggle leaves it, like in lists
          if (!inSummary && $from.depth === d + 1 && $from.parent.content.size === 0 && $from.index(d) === t.childCount - 1) return editor.commands.liftEmptyBlock();
          return false;
        }
        return false;
      },
      Backspace: ({ editor }) => { // Backspace in an empty, content-less toggle turns it back into a plain line
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.parent.content.size !== 0) return false;
        const t = $from.depth >= 1 ? $from.node($from.depth - 1) : null;
        if (t?.type.name === 'toggle' && t.childCount === 1) return editor.commands.lift('toggle');
        return false;
      },
    };
  },
});
