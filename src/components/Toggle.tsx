import { Node, Editor, mergeAttributes, wrappingInputRule } from '@tiptap/core';
import type { Node as PMNode, ResolvedPos } from '@tiptap/pm/model';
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

/** The innermost toggle around a position: its depth, node and start position. */
function findToggle($from: ResolvedPos) {
  for (let d = $from.depth; d > 0; d--) if ($from.node(d).type.name === 'toggle') return { d, node: $from.node(d), before: $from.before(d) };
  return null;
}
const setOpen = (editor: Editor, at: { node: PMNode; before: number }, open: boolean) =>
  editor.commands.command(({ tr }) => { tr.setNodeMarkup(at.before, undefined, { ...at.node.attrs, open }); return true; });

declare module '@tiptap/core' {
  interface Commands<ReturnType> { toggle: { /** Wrap the current block in a toggle, or take it out of the toggle it is in. */ toggleToggle: () => ReturnType } }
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
  addCommands() {
    return { toggleToggle: () => ({ editor, commands }) => (editor.isActive('toggle') ? commands.lift('toggle') : commands.wrapIn('toggle', { open: true })) };
  },
  addKeyboardShortcuts() {
    return {
      'Mod-Alt-7': ({ editor }) => editor.commands.toggleToggle(), // Notion's shortcut
      'Mod-Enter': ({ editor }) => { // Ctrl+Enter folds or unfolds the toggle you are in
        const t = findToggle(editor.state.selection.$from);
        return t ? setOpen(editor, t, !t.node.attrs.open) : false;
      },
      Enter: ({ editor }) => {
        const { $from, empty } = editor.state.selection, t = findToggle($from);
        if (!empty || !t) return false;
        const inSummary = $from.index(t.d) === 0 && $from.depth === t.d + 1;
        if (inSummary && !t.node.attrs.open) {
          if ($from.parentOffset === $from.parent.content.size) { // end of a closed toggle: new line below it, like Notion
            const after = $from.after(t.d);
            return editor.chain().insertContentAt(after, { type: 'paragraph' }).focus(after + 1).run();
          }
          setOpen(editor, t, true); // split mid-text: open so the rest stays visible
          return false;
        }
        // Enter on an empty last line inside the toggle leaves it, like in lists
        if (!inSummary && $from.depth === t.d + 1 && $from.parent.content.size === 0 && $from.index(t.d) === t.node.childCount - 1) return editor.commands.liftEmptyBlock();
        return false;
      },
      Backspace: ({ editor }) => { // Backspace in an empty title: the toggle dissolves and its inside lines stay as plain lines
        const { $from, empty } = editor.state.selection;
        if (!empty || $from.parentOffset !== 0 || $from.parent.content.size !== 0) return false;
        const t = $from.depth >= 1 ? $from.node($from.depth - 1) : null;
        if (t?.type.name !== 'toggle') return false;
        if (t.childCount === 1) return editor.commands.lift('toggle');
        if ($from.index($from.depth - 1) === 0) {
          const at = $from.before($from.depth - 1), inner = t.content.cut($from.parent.nodeSize);
          return editor.chain().command(({ tr }) => { tr.replaceWith(at, at + t.nodeSize, inner); return true; }).setTextSelection(at + 1).run();
        }
        return false;
      },
    };
  },
});
