/**
 * Small helpers for editing a page's HTML (the editor's own format) without a DOM, used by the Memoraine MCP tools.
 * Text inside the HTML is escaped (&amp; &lt; &gt;), so a literal "<" never looks like a tag.
 */
const VOID = new Set(['img', 'br', 'hr', 'input', 'meta', 'link']);
const decode = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const plain = html => decode(html.replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
const TAG = /<(\/?)([a-zA-Z][a-zA-Z0-9]*)\b[^>]*?(\/?)>/g;

/** The top-level blocks of the HTML as [{ start, end, html }] (end is exclusive). */
function blocks(html) {
  const out = []; let depth = 0, start = 0; TAG.lastIndex = 0; let m;
  while ((m = TAG.exec(html))) {
    const name = m[2].toLowerCase(), closing = !!m[1], selfClosing = !!m[3] || VOID.has(name);
    if (!closing) {
      if (depth === 0) start = m.index;
      if (selfClosing) { if (depth === 0) out.push({ start, end: TAG.lastIndex, html: html.slice(start, TAG.lastIndex) }); }
      else depth++;
    } else if (depth > 0 && --depth === 0) out.push({ start, end: TAG.lastIndex, html: html.slice(start, TAG.lastIndex) });
  }
  return out;
}

/** Where the element opened at `from` (a "<div ..." start) closes: the index just before its closing tag, and just after it. */
function closeOf(html, from, name = 'div') {
  const re = new RegExp(`<(/?)${name}\\b[^>]*>`, 'gi'); re.lastIndex = from; let depth = 0, m;
  while ((m = re.exec(html))) {
    depth += m[1] ? -1 : 1;
    if (depth === 0) return { inner: m.index, after: re.lastIndex };
  }
  return null;
}

const matchRank = (text, want) => { const t = text.toLowerCase(), w = want.toLowerCase().trim(); return t === w ? 0 : t.startsWith(w) ? 1 : t.includes(w) ? 2 : 9; };

/** Insert `newHtml` after the first top-level block whose text matches (best match: exact, then starts with, then contains). */
function insertAfterBlock(html, match, newHtml) {
  const list = blocks(html).map(b => ({ b, r: matchRank(plain(b.html), match) })).filter(x => x.r < 9).sort((x, y) => x.r - y.r || x.b.start - y.b.start);
  if (!list.length) throw new Error(`No block on the page contains "${match}"`);
  const at = list[0].b.end;
  return html.slice(0, at) + newHtml + html.slice(at);
}

/** All toggles in the HTML: { start, inner, after, title }. */
function toggles(html) {
  const out = []; const re = /<div\b[^>]*data-toggle[^>]*>/gi; let m;
  while ((m = re.exec(html))) {
    const c = closeOf(html, m.index); if (!c) continue;
    const body = html.slice(m.index + m[0].length, c.inner), first = /^\s*<(p|h[1-6])\b[^>]*>[\s\S]*?<\/\1>/i.exec(body);
    out.push({ start: m.index, inner: c.inner, after: c.after, title: plain(first ? first[0] : body), open: !/data-open="false"/.test(m[0]) });
  }
  return out;
}

/** Insert `newHtml` at the end of the toggle whose heading matches `title`, and open it so the new text is visible. */
function insertIntoToggle(html, title, newHtml) {
  const list = toggles(html).map(t => ({ t, r: matchRank(t.title, title) })).filter(x => x.r < 9).sort((x, y) => x.r - y.r || x.t.start - y.t.start);
  if (!list.length) throw new Error(`No toggle on the page has a heading like "${title}"`);
  const t = list[0].t;
  const openTag = html.slice(t.start, html.indexOf('>', t.start) + 1);
  const opened = openTag.replace('data-open="false"', 'data-open="true"');
  return html.slice(0, t.start) + opened + html.slice(t.start + openTag.length, t.inner) + newHtml + html.slice(t.inner);
}

/** Replace text (never tag names or attributes). Returns { html, count }. */
function replaceText(html, find, replacement, all = false) {
  if (!find) throw new Error('"find" cannot be empty');
  const f = esc(find), r = esc(replacement); let count = 0;
  const out = html.split(/(<[^>]+>)/).map(part => {
    if (part.startsWith('<') && part.endsWith('>')) return part;
    if (!part.includes(f)) return part;
    if (all) { const n = part.split(f).length - 1; count += n; return part.split(f).join(r); }
    if (count) return part;
    count = 1; return part.replace(f, () => r);
  }).join('');
  return { html: out, count };
}

module.exports = { blocks, closeOf, toggles, insertAfterBlock, insertIntoToggle, replaceText, plain, esc, decode };
