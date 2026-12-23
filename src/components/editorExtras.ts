import { Node, mergeAttributes, InputRule, Extension } from '@tiptap/core';
import { emojiFor } from '../emoji';

declare module '@tiptap/core' {
  interface Commands<ReturnType> {
    callout: { /** Wrap the current block in a callout box (or switch its kind, or take it out when it already is that kind). */ toggleCallout: (kind: string) => ReturnType };
    dateMention: { insertDate: (date: string) => ReturnType };
  }
}

export const CALLOUTS: Record<string, string> = { info: '💡', warning: '⚠️', success: '✅', danger: '🚫' };

/** A tinted box with an icon, for tips and warnings. Content is ordinary blocks. */
export const Callout = Node.create({
  name: 'callout', group: 'block', content: 'block+', defining: true,
  addAttributes() { return { kind: { default: 'info', parseHTML: el => el.getAttribute('data-callout') || 'info', renderHTML: a => ({ 'data-callout': a.kind }) } }; },
  parseHTML() { return [{ tag: 'div[data-callout]' }]; },
  renderHTML({ node, HTMLAttributes }) { return ['div', mergeAttributes({ 'data-icon': CALLOUTS[node.attrs.kind] ?? '💡' }, HTMLAttributes), 0]; },
  addCommands() {
    return {
      toggleCallout: (kind: string) => ({ editor, commands }) => {
        if (editor.isActive('callout', { kind })) return commands.lift('callout');
        if (editor.isActive('callout')) return commands.updateAttributes('callout', { kind });
        return commands.wrapIn('callout', { kind });
      },
    };
  },
});

const label = (d: string) => new Date(d + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' });

/** A date inside the text. Click it to open that day in the Calendar. */
export const DateMention = Node.create({
  name: 'dateMention', group: 'inline', inline: true, atom: true, selectable: true,
  addAttributes() { return { date: { default: '', parseHTML: el => el.getAttribute('data-date') || '', renderHTML: a => ({ 'data-date': a.date }) } }; },
  parseHTML() { return [{ tag: 'span[data-date]' }]; },
  renderHTML({ node, HTMLAttributes }) { return ['span', mergeAttributes({ class: 'date-mention', title: 'Open this day in the Calendar' }, HTMLAttributes), label(node.attrs.date)]; },
  renderText({ node }) { return label(node.attrs.date); },
  addCommands() { return { insertDate: (date: string) => ({ commands }) => commands.insertContent([{ type: 'dateMention', attrs: { date } }, { type: 'text', text: ' ' }]) }; },
  addInputRules() {
    const day = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    return [new InputRule({
      find: /(?:^|\s)@(today|tomorrow|yesterday)\s$/i,
      handler: ({ state, range, match }) => {
        const w = match[1].toLowerCase(), date = day(w === 'today' ? 0 : w === 'tomorrow' ? 1 : -1), lead = match[0].startsWith('@') ? 0 : 1;
        state.tr.replaceWith(range.from + lead, range.to, [this.type.create({ date }), state.schema.text(' ')]);
      },
    })];
  },
});

/** Typing :smile: (with the closing colon) puts the emoji in. Unknown names are left alone. */
export const EmojiShortcodes = Extension.create({
  name: 'emojiShortcodes',
  addInputRules() {
    return [new InputRule({
      find: /(?:^|\s)(:([a-z0-9_]{2,20}):)$/i,
      handler: ({ state, range, match }) => {
        const e = emojiFor(match[2]); if (!e) return null;
        const start = range.from + match[0].length - match[1].length;
        state.tr.replaceWith(start, range.to, state.schema.text(e));
      },
    })];
  },
});
