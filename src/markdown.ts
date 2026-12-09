/**
 * Turns the <ul>/<ol> lists in editor HTML into Markdown lines, nesting included.
 * Everything outside lists is passed through untouched; tags inside a list item (paragraphs, task-item wrappers) are dropped.
 */
export function listsToMarkdown(html: string): string {
  const parts = html.split(/(<[^>]+>)/);
  const stack: { ordered: boolean; n: number }[] = [];
  let out = '';
  let line = false; // a list line is being written
  const endLine = () => { if (line) { out += '\n'; line = false; } };
  for (const part of parts) {
    const tag = /^<(\/?)([a-zA-Z0-9]+)([^>]*)>$/.exec(part);
    if (!tag) {
      if (!stack.length) out += part;
      else if (line && part.trim()) out += part.replace(/\s+/g, ' ');
      continue;
    }
    const [, close, rawName, attrs] = tag, name = rawName.toLowerCase();
    if (name === 'ul' || name === 'ol') {
      if (!close) { endLine(); stack.push({ ordered: name === 'ol', n: 0 }); }
      else if (stack.length) { endLine(); stack.pop(); if (!stack.length) out += '\n'; }
      else out += part;
    } else if (!stack.length) {
      out += part;
    } else if (name === 'li') {
      if (!close) {
        endLine();
        const top = stack[stack.length - 1]; top.n++;
        const task = /data-checked="(true|false)"/.exec(attrs);
        const mark = task ? `- [${task[1] === 'true' ? 'x' : ' '}] ` : top.ordered ? `${top.n}. ` : '- ';
        out += '   '.repeat(stack.length - 1) + mark; line = true;
      } else endLine();
    } else if (name === 'p' && close && line) {
      out += ' '; // two paragraphs in one item stay on one line
    }
    // any other tag inside a list (label, input, span, div...) is dropped
  }
  return out.replace(/ +\n/g, '\n');
}
