/**
 * Block-level editing of a page's HTML (the editor's own format) for the Memoraine MCP tools, without a DOM.
 * A block id is its position: "2" is the third top-level block, "2.0.1" the second block inside the first block inside it.
 * Ids describe the page as it is NOW, so read them again (get_page_blocks) after any change.
 * Inside a toggle the heading is not a child (it is the toggle's own text); inside a list item the first paragraph is its own text.
 */
const { toHtml, inline } = require('./markdown.cjs');
const { plain } = require('./html-edit.cjs');

const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link', 'col']);
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b([^>]*?)(\/?)>/g;

/** The elements of the HTML as a tree of { tag, attrs, start, openEnd, closeStart, end, kids }. */
function parse(html) {
  const roots = [], stack = []; TAG.lastIndex = 0; let m;
  while ((m = TAG.exec(html))) {
    const tag = m[2].toLowerCase();
    if (!m[1]) {
      const n = { tag, attrs: m[3], start: m.index, openEnd: TAG.lastIndex, closeStart: TAG.lastIndex, end: TAG.lastIndex, kids: [] };
      (stack.length ? stack[stack.length - 1].kids : roots).push(n);
      if (!m[4] && !VOID.has(tag)) stack.push(n);
    } else {
      let i = stack.length - 1; while (i >= 0 && stack[i].tag !== tag) i--;
      if (i < 0) continue;
      const n = stack[i]; n.closeStart = m.index; n.end = TAG.lastIndex; stack.length = i;
    }
  }
  for (const n of stack) { n.closeStart = n.end = html.length; } // unclosed at the end of the page
  return roots;
}

const isToggle = n => n.tag === 'div' && /\bdata-toggle\b/.test(n.attrs);
const isHeadOrP = n => n.tag === 'p' || /^h[1-6]$/.test(n.tag);

/** For a block: the element holding its own text (or null), the blocks inside it, and where new blocks go. */
function shape(n) {
  if (isHeadOrP(n)) return { own: n, kids: [], endAt: null, startAt: null };
  if (isToggle(n)) { const own = n.kids[0] && isHeadOrP(n.kids[0]) ? n.kids[0] : null; return { own, kids: own ? n.kids.slice(1) : n.kids, endAt: n.closeStart, startAt: own ? own.end : n.openEnd }; }
  if (n.tag === 'li') {
    const wrap = n.kids.find(k => k.tag === 'div') && n.kids.some(k => k.tag === 'label') ? n.kids.find(k => k.tag === 'div') : n; // task items keep their content in a div
    const own = wrap.kids[0] && isHeadOrP(wrap.kids[0]) ? wrap.kids[0] : null;
    return { own, kids: own ? wrap.kids.slice(1) : wrap.kids, endAt: wrap.closeStart, startAt: own ? own.end : wrap.openEnd };
  }
  if (n.tag === 'ul' || n.tag === 'ol') return { own: null, kids: n.kids.filter(k => k.tag === 'li'), endAt: null, startAt: null, list: true };
  if (n.tag === 'blockquote' || (n.tag === 'div' && n.kids.length)) return { own: null, kids: n.kids, endAt: n.closeStart, startAt: n.openEnd };
  return { own: null, kids: [], endAt: null, startAt: null, leaf: true };
}

function typeOf(n) {
  if (/^h[1-6]$/.test(n.tag)) return 'heading';
  if (n.tag === 'p') return 'paragraph';
  if (n.tag === 'ul' || n.tag === 'ol') return 'list';
  if (n.tag === 'li') return 'list_item';
  if (isToggle(n)) return 'toggle';
  if (n.tag === 'div' && /\bdata-callout\b/.test(n.attrs)) return 'callout';
  if (n.tag === 'div' && /\bdata-database\b/.test(n.attrs)) return 'database';
  return { table: 'table', pre: 'code', blockquote: 'quote', hr: 'rule', img: 'image' }[n.tag] || n.tag;
}

const textOf = (html, n) => { const s = shape(n); return s.own ? plain(html.slice(s.own.openEnd, s.own.closeStart)) : s.leaf ? plain(html.slice(n.start, n.end)) : ''; };

/** Describe the blocks: [{ id, type, text, ... , children }]. */
function describe(html) {
  const walk = (nodes, prefix) => nodes.map((n, i) => {
    const id = prefix ? `${prefix}.${i}` : String(i), s = shape(n), out = { id, type: typeOf(n) };
    if (/^h[1-6]$/.test(n.tag)) out.level = +n.tag[1];
    if (n.tag === 'ul' || n.tag === 'ol') out.style = /data-type="taskList"/.test(n.attrs) ? 'task' : n.tag === 'ol' ? 'numbered' : 'bullet';
    if (n.tag === 'li' && /data-checked="true"/.test(n.attrs)) out.checked = true;
    if (isToggle(n)) out.open = !/data-open="false"/.test(n.attrs);
    const text = textOf(html, n); if (text || !s.kids.length) out.text = text;
    if (s.kids.length) out.children = walk(s.kids, id);
    return out;
  });
  return walk(parse(html), '');
}

/** Find a block by id. Returns { node, siblings, index, id }. */
function find(html, id) {
  if (typeof id !== 'string' || !/^\d+(\.\d+)*$/.test(id)) throw new Error(`"${id}" is not a block id (ids look like "3" or "3.0.1"; use get_page_blocks)`);
  let list = parse(html), node = null, index = 0;
  for (const part of id.split('.')) {
    if (node) list = shape(node).kids;
    index = +part;
    if (index >= list.length) throw new Error(`No block with id "${id}" on this page (it may have moved; read the ids again with get_page_blocks)`);
    node = list[index];
  }
  return { node, siblings: list, index, id };
}

const splice = (html, edits) => { // edits: [{ pos, del, ins }], applied from the end so earlier offsets stay valid
  let out = html;
  for (const e of [...edits].sort((a, b) => b.pos - a.pos || (b.del > 0) - (a.del > 0))) out = out.slice(0, e.pos) + (e.ins || '') + out.slice(e.pos + (e.del || 0));
  return out;
};
const dropEmptyLists = html => { let prev; do { prev = html; html = html.replace(/<(ul|ol)\b[^>]*>\s*<\/\1>/g, ''); } while (html !== prev); return html; };
const openToggle = (html, n) => isToggle(n) && /data-open="false"/.test(n.attrs) ? [{ pos: n.start, del: n.openEnd - n.start, ins: html.slice(n.start, n.openEnd).replace('data-open="false"', 'data-open="true"') }] : [];

/** Turn what is being inserted into HTML. */
const toBlocksHtml = (content, format) => {
  if (!['markdown', 'html'].includes(format)) throw new Error('format must be markdown or html');
  const h = format === 'html' ? String(content) : toHtml(content);
  if (!h.trim()) throw new Error('There is nothing to insert (content is empty)');
  return h;
};
const listItemsOf = h => { const m = /^\s*<(ul|ol)\b[^>]*>([\s\S]*)<\/\1>\s*$/.exec(h); return m && !/<\/(ul|ol)>[\s\S]*<(ul|ol)\b/.test(m[2].replace(/<(ul|ol)\b[\s\S]*?<\/\1>/g, '')) ? m[2] : null; };

/** Where an insertion lands relative to a block: { pos, edits (extra), html (possibly adjusted), parent } */
function place(html, f, where, position, newHtml) {
  const n = f.node, s = shape(n);
  if (where === 'before' || where === 'after') {
    let ins = newHtml;
    if (n.tag === 'li') { ins = listItemsOf(newHtml); if (ins == null) throw new Error('Next to a list item, give Markdown list items ("- text")'); }
    return { pos: where === 'before' ? n.start : n.end, ins, extra: [] };
  }
  if (where !== 'inside') throw new Error('where must be inside, before or after');
  if (s.endAt == null) throw new Error(`Cannot put blocks inside a ${typeOf(n)}; use before or after`);
  return { pos: position === 'start' ? s.startAt : s.endAt, ins: newHtml, extra: openToggle(html, n) };
}

/** Add Markdown (or HTML) inside a block (at its end or start), or before or after it. */
function insertBlocks(html, id, content, { where = 'inside', position = 'end', format = 'markdown' } = {}) {
  const f = find(html, id), p = place(html, f, where, position, toBlocksHtml(content, format));
  return splice(html, [{ pos: p.pos, del: 0, ins: p.ins }, ...p.extra]);
}

/** Change the text of one block (a paragraph, heading, list item or toggle heading). `text` may use inline Markdown. */
function updateBlock(html, id, text, expect) {
  const f = find(html, id), s = shape(f.node);
  if (!s.own) throw new Error(`A ${typeOf(f.node)} has no text of its own to change; change its items or children, or use replace_page_content`);
  if (expect !== undefined && !textOf(html, f.node).includes(expect)) throw new Error(`Block ${id} does not contain "${expect}" (it says "${textOf(html, f.node)}"); nothing was changed`);
  const one = String(text).replace(/\s*\n\s*/g, ' ').trim();
  return splice(html, [{ pos: s.own.openEnd, del: s.own.closeStart - s.own.openEnd, ins: inline(one) }]);
}

/** Put something else in the place of a block. Returns the new HTML and what was there. */
function replaceBlock(html, id, content, { format = 'markdown', expect } = {}) {
  const { node } = find(html, id);
  if (expect !== undefined && !textOf(html, node).includes(expect)) throw new Error(`Block ${id} does not contain "${expect}" (it says "${textOf(html, node)}"); nothing was changed`);
  let ins = toBlocksHtml(content, format);
  if (node.tag === 'li') { ins = /^\s*<li\b/.test(ins) ? ins : listItemsOf(ins); if (ins == null) throw new Error('In the place of a list item, give list items ("- text")'); }
  return { html: splice(html, [{ pos: node.start, del: node.end - node.start, ins }]), removed: html.slice(node.start, node.end) };
}
/** Tick or untick a to-do, open or close a toggle. taskId: the task a to-do stands for, if any. */
function setState(html, id, { checked, open }) {
  const { node } = find(html, id), tag = html.slice(node.start, node.openEnd), edits = [];
  const put = (t, name, value) => (new RegExp(`\\b${name}="[^"]*"`).test(t) ? t.replace(new RegExp(`\\b${name}="[^"]*"`), `${name}="${value}"`) : t.replace(/>$/, ` ${name}="${value}">`));
  if (checked !== undefined) {
    if (node.tag !== 'li' || !/\bdata-(checked|type="taskItem")/.test(node.attrs)) throw new Error(`Block ${id} is a ${typeOf(node)}, not a to-do`);
    edits.push({ pos: node.start, del: tag.length, ins: put(tag, 'data-checked', !!checked) });
    const box = node.kids.find(k => k.tag === 'label')?.kids.find(k => k.tag === 'input');
    if (box) edits.push({ pos: box.start, del: box.openEnd - box.start, ins: `<input type="checkbox"${checked ? ' checked="checked"' : ''}>` });
  }
  if (open !== undefined) { if (!isToggle(node)) throw new Error(`Block ${id} is a ${typeOf(node)}, not a toggle`); edits.push({ pos: node.start, del: tag.length, ins: put(tag, 'data-open', !!open) }); }
  return { html: splice(html, edits), taskId: Number(/\bdata-task-id="(\d+)"/.exec(node.attrs)?.[1]) || null };
}

/** Remove a block. Returns the new HTML and the HTML that was removed (so it can be put back). */
function deleteBlock(html, id, expect) {
  const f = find(html, id);
  if (expect !== undefined && !textOf(html, f.node).includes(expect)) throw new Error(`Block ${id} does not contain "${expect}" (it says "${textOf(html, f.node)}"); nothing was changed`);
  let target = f.node;
  if (f.node.tag === 'li' && f.siblings.length === 1) { // the only item: take the whole list with it
    const list = findList(html, f.node);
    if (list) target = list;
  }
  return { html: dropEmptyLists(splice(html, [{ pos: target.start, del: target.end - target.start }])), removed: html.slice(f.node.start, f.node.end), type: typeOf(f.node), text: textOf(html, f.node) };
}
function findList(html, li) { // the ul/ol directly around an item
  const walk = nodes => { for (const n of nodes) { if ((n.tag === 'ul' || n.tag === 'ol') && n.kids.includes(li)) return n; const r = walk(n.kids); if (r) return r; } return null; };
  return walk(parse(html));
}

/** Move one or more blocks to inside, before or after another block, without copying: they are cut from where they were. */
function moveBlocks(html, ids, toId, { where = 'inside', position = 'end' } = {}) {
  if (!Array.isArray(ids) || !ids.length) throw new Error('ids must list at least one block');
  const moved = ids.map(id => ({ id, f: find(html, id) })); const dest = find(html, toId);
  if (new Set(ids).size !== ids.length) throw new Error('The same block is listed twice');
  const within = (a, b) => a.start >= b.start && a.end <= b.end; // a is b or inside b
  for (const m of moved) {
    if (within(dest.node, m.f.node)) throw new Error(`Cannot move block ${m.id} into itself or one of its own blocks`);
    for (const o of moved) if (o !== m && within(m.f.node, o.f.node)) throw new Error(`Block ${m.id} is inside block ${o.id}; move only one of them`);
  }
  const items = moved.filter(m => m.f.node.tag === 'li').length;
  if (items && items !== moved.length) throw new Error('List items can only be moved together with other list items');
  const destIsItemSide = dest.node.tag === 'li' && (where === 'before' || where === 'after');
  if (items && !destIsItemSide) throw new Error('List items can only be moved before or after another list item');
  if (!items && destIsItemSide) throw new Error('Only list items can go next to a list item');
  moved.sort((a, b) => a.f.node.start - b.f.node.start);
  const chunk = moved.map(m => html.slice(m.f.node.start, m.f.node.end)).join('');
  const p = place(html, dest, where, position, items ? `<ul>${chunk}</ul>` : chunk); // list items are checked as a list, then inserted as the bare items
  const ins = items ? chunk : p.ins; // items are already <li>…</li>
  return dropEmptyLists(splice(html, [...moved.map(m => ({ pos: m.f.node.start, del: m.f.node.end - m.f.node.start })), { pos: p.pos, del: 0, ins }, ...p.extra]));
}

module.exports = { describe, find, insertBlocks, replaceBlock, setState, updateBlock, deleteBlock, moveBlocks, parse };
