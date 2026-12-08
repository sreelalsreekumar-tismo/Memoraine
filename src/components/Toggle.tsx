import { Node, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import { NodeViewContent, NodeViewWrapper, ReactNodeViewRenderer, NodeViewProps } from '@tiptap/react';

/** Collapsible "toggle list" block: the first paragraph is the heading, everything after it folds away. */
function ToggleView({ node, updateAttributes, editor, getPos }: NodeViewProps) {
  const open = !!node.attrs.open;
  const flip = () => {
    if (open) { // collapsing: do not leave the cursor inside the content that is about to disappear
      const pos = getPos(), summaryEnd = (pos ?? 0) + node.firstChild!.nodeSize;
      if (pos != null && editor.state.selection.from > summaryEnd) editor.commands.setTextSelection(summaryEnd);
    }
    updateAttributes({ open: !open });
  };
  const addInside = () => { // click the hint to start writing inside
    const pos = getPos(); if (pos == null) return;
    const at = pos + node.nodeSize - 1;
    editor.chain().insertContentAt(at, { type: 'paragraph' }).focus(at + 1).run();
  };
  return (
    <NodeViewWrapper className={'toggle' + (open ? ' open' : '')}>
      <button type="button" className="toggle-btn" contentEditable={false} aria-label={open ? 'Collapse' : 'Expand'} aria-expanded={open}
        onMouseDown={e => e.preventDefault()} onClick={flip}>
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M9 6l6 6-6 6" /></svg>
      </button>
      <div className="toggle-main">
        <NodeViewContent className="toggle-content" />
        {open && node.childCount === 1 && <div className="toggle-hint" contentEditable={false} onClick={addInside}>Empty toggle. Click or press Enter to add content inside.</div>}
      </div>
    </NodeViewWrapper>
  );
}

export const Toggle = Node.create({
  name: 'toggle',
  group: 'block',
  content: '(paragraph | heading) block*',
  defining: true,
  priority: 1000, // so "> " makes a toggle before the quote rule can claim it
  addAttributes() {
    return { open: { default: true, parseHTML: el => el.getAttribute('data-open') !== 'false', renderHTML: a => ({ 'data-open': String(!!a.open) }) } };
  },
  parseHTML() { return [{ tag: 'div[data-toggle]' }]; },
  renderHTML({ HTMLAttributes }) { return ['div', mergeAttributes({ 'data-toggle': '' }, HTMLAttributes), 0]; },
  addNodeView() { return ReactNodeViewRenderer(ToggleView); },
  addInputRules() { return [wrappingInputRule({ find: /^\s*>\s$/, type: this.type, getAttributes: () => ({ open: true }) })]; },
  addKeyboardShortcuts() {
    return {
      'Mod-Alt-7': ({ editor }) => (editor.isActive('toggle') ? editor.commands.lift('toggle') : editor.commands.wrapIn('toggle', { open: true })), // Notion's shortcut: wrap or unwrap
      'Mod-Enter': ({ editor }) => { // Ctrl+Enter folds or unfolds the toggle you are in
        const { $from } = editor.state.selection;
        for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'toggle') {
          const t = $from.node(d), before = $from.before(d);
          return editor.commands.command(({ tr }) => { tr.setNodeMarkup(before, undefined, { ...t.attrs, open: !t.attrs.open }); return true; });
        }
        return false;
      },
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection; if (!empty) return false;
        for (let d = $from.depth; d > 0; d--) {
          if ($from.node(d).type.name !== 'toggle') continue;
          const t = $from.node(d), inSummary = $from.index(d) === 0 && $from.depth === d + 1;
          if (inSummary && !t.attrs.open) {
            if ($from.parentOffset === $from.parent.content.size) { // end of a closed toggle: new line below it, like Notion
              const after = $from.after(d);
              return editor.chain().insertContentAt(after, { type: 'paragraph' }).focus(after + 1).run();
            }
            editor.commands.command(({ tr }) => { tr.setNodeMarkup($from.before(d), undefined, { ...t.attrs, open: true }); return true; }); // split mid-text: open so the rest stays visible
            return false;
          }
          // Enter on an empty last line inside the toggle leaves it, like in lists
          if (!inSummary && $from.depth === d + 1 && $from.parent.content.size === 0 && $from.index(d) === t.childCount - 1) return editor.commands.liftEmptyBlock();
          return false;
        }
        return false;
      },
      Backspace: ({ editor }) => { // Backspace in an empty title: promote the next line, or (nothing inside) turn the toggle back into a plain line
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.parent.content.size !== 0) return false;
        const t = $from.depth >= 1 ? $from.node($from.depth - 1) : null;
        if (t?.type.name !== 'toggle') return false;
        if (t.childCount === 1) return editor.commands.lift('toggle');
        if ($from.index($from.depth - 1) === 0 && ['paragraph', 'heading'].includes(t.child(1).type.name)) {
          // empty title but there is content inside: the next line becomes the title, the toggle stays a toggle
          const start = $from.before();
          return editor.chain().command(({ tr }) => { tr.delete(start, start + $from.parent.nodeSize); return true; }).setTextSelection(start + 1).run();
        }
        return false;
      },
    };
  },
});
