/**
 * Markdown -> the editor's HTML, for the Memoraine MCP tools.
 * Supports: # headings (1-6), paragraphs, **bold**, *italic*, ~~strike~~, ==highlight==, `code`, [links](https://...),
 * - bullet / 1. numbered / - [ ] task lists (nested by indentation), fenced ``` code blocks, --- rules, | tables |,
 * and toggles: a line starting with "> " is a toggle heading; the lines under it that are indented by two spaces are inside it.
 * Everything else is plain text and is HTML-escaped, so a pasted "<script>" stays text.
 */
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

function inline(raw) {
  const codes = [];
  let s = esc(raw).replace(/`([^`]+)`/g, (_, c) => { codes.push(c); return '\u0001' + (codes.length - 1) + '\u0001'; });
  s = s.replace(/\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__/g, (_, a, b) => `<strong>${a ?? b}</strong>`);
  s = s.replace(/(?<![*\w])\*(?![\s*])(.+?)(?<![\s*])\*(?![*\w])/g, '<em>$1</em>');
  s = s.replace(/(?<![_\w])_(?![\s_])(.+?)(?<![\s_])_(?![_\w])/g, '<em>$1</em>');
  s = s.replace(/~~(?=\S)(.+?)(?<=\S)~~/g, '<s>$1</s>');
  s = s.replace(/==(?=\S)(.+?)(?<=\S)==/g, '<mark>$1</mark>');
  s = s.replace(/\[([^\]]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)/g, (m, label, url) => (/^(https?:|mailto:)/i.test(url) ? `<a href="${url}">${label}</a>` : label));
  return s.replace(/\u0001(\d+)\u0001/g, (_, i) => `<code>${codes[+i]}</code>`);
}

const ITEM = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
const HR = /^\s*([-*_])(\s*\1){2,}\s*$/;
const SEP = /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/;
const indentOf = s => s.replace(/\t/g, '    ').length - s.replace(/\t/g, '    ').trimStart().length;
const cells = line => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(c => c.trim());

function renderItems(items) {
  let out = '', i = 0;
  const kind = it => (it.task !== null ? 'task' : it.ordered ? 'ol' : 'ul');
  while (i < items.length) {
    const k = kind(items[i]); let j = i; while (j < items.length && kind(items[j]) === k) j++;
    const group = items.slice(i, j), body = group.map(it => {
      const kids = it.children.length ? renderItems(it.children) : '';
      return k === 'task'
        ? `<li data-checked="${it.task}" data-type="taskItem"><label><input type="checkbox"${it.task ? ' checked' : ''}><span></span></label><div><p>${inline(it.text)}</p>${kids}</div></li>`
        : `<li><p>${inline(it.text)}</p>${kids}</li>`;
    }).join('');
    if (k === 'task') out += `<ul data-type="taskList">${body}</ul>`;
    else if (k === 'ol') out += `<ol${group[0].num > 1 ? ` start="${group[0].num}"` : ''}>${body}</ol>`;
    else out += `<ul>${body}</ul>`;
    i = j;
  }
  return out;
}

function parse(lines) {
  const out = []; let i = 0;
  while (i < lines.length) {
    const line = lines[i].replace(/\s+$/, '');
    if (!line.trim()) { i++; continue; }
    let m;
    if (/^\s*```/.test(line)) { // fenced code block
      const code = []; i++;
      while (i < lines.length && !/^\s*```/.test(lines[i])) code.push(lines[i++]);
      i++; out.push(`<pre><code>${esc(code.join('\n'))}</code></pre>`); continue;
    }
    if ((m = /^(#{1,6})\s+(.*)$/.exec(line))) { out.push(`<h${m[1].length}>${inline(m[2])}</h${m[1].length}>`); i++; continue; }
    if (HR.test(line)) { out.push('<hr>'); i++; continue; }
    if ((m = /^>\s?(.*)$/.exec(line))) { // toggle: the indented lines below belong inside it
      const body = []; i++;
      while (i < lines.length) {
        const l = lines[i];
        if (/^( {2}|\t)/.test(l)) { body.push(l.replace(/^( {2}|\t)/, '')); i++; continue; }
        if (!l.trim()) { let k = i; while (k < lines.length && !lines[k].trim()) k++; if (k < lines.length && /^( {2}|\t)/.test(lines[k])) { body.push(''); i++; continue; } }
        break;
      }
      out.push(`<div data-toggle="" data-open="true"><p>${inline(m[1])}</p>${parse(body)}</div>`); continue;
    }
    if (line.includes('|') && i + 1 < lines.length && SEP.test(lines[i + 1]) && lines[i + 1].includes('-')) { // table
      const head = cells(line); i += 2; const rows = [];
      while (i < lines.length && lines[i].trim() && lines[i].includes('|')) rows.push(cells(lines[i++]));
      const row = (cs, tag) => `<tr>${head.map((_, c) => `<${tag}><p>${inline(cs[c] ?? '')}</p></${tag}>`).join('')}</tr>`;
      out.push(`<table><tbody>${row(head, 'th')}${rows.map(r => row(r, 'td')).join('')}</tbody></table>`); continue;
    }
    if (ITEM.test(line)) { // a list, with nesting by indentation
      const root = [], stack = [];
      while (i < lines.length && ITEM.test(lines[i].replace(/\s+$/, ''))) {
        const [, ind, marker, rest] = ITEM.exec(lines[i].replace(/\s+$/, ''));
        const task = /^[-*+]$/.test(marker) ? /^\[( |x|X)\]\s+(.*)$/.exec(rest) : null;
        const item = { indent: indentOf(ind), ordered: /\d/.test(marker), num: parseInt(marker, 10) || 1, task: task ? task[1] !== ' ' : null, text: task ? task[2] : rest, children: [] };
        while (stack.length && stack[stack.length - 1].indent >= item.indent) stack.pop();
        (stack.length ? stack[stack.length - 1].children : root).push(item); stack.push(item); i++;
      }
      out.push(renderItems(root)); continue;
    }
    out.push(`<p>${inline(line.trim())}</p>`); i++; // one paragraph per line, like the earlier behaviour
  }
  return out.join('');
}

/** Light Markdown (or plain text) -> the editor's HTML. */
function toHtml(md) { return parse(String(md).replace(/\r\n/g, '\n').split('\n')); }

module.exports = { toHtml, inline, esc };
