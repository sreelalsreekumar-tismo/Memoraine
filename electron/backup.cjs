// Export every page as a Markdown file (a folder per section / parent page) and import Markdown, HTML or Notion exports.
const fs = require('fs'), path = require('path');
const { toHtml } = require('./markdown.cjs');

const unesc = s => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const stripTags = h => unesc(String(h).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The editor's HTML as Markdown (headings, lists with nesting and tasks, tables, quotes, code, links, bold/italic). */
function htmlToMd(html) {
  const inl = h => h
    .replace(/<span[^>]*data-page-link[^>]*>(.*?)<\/span>/gi, '[[$1]]')
    .replace(/<span[^>]*data-date="([^"]*)"[^>]*>.*?<\/span>/gi, '$1')
    .replace(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/gi, '[$2]($1)')
    .replace(/<(strong|b)>(.*?)<\/\1>/gi, '**$2**').replace(/<(em|i)>(.*?)<\/\1>/gi, '*$2*').replace(/<code>(.*?)<\/code>/gi, '`$1`')
    .replace(/<mark[^>]*>(.*?)<\/mark>/gi, '==$1==').replace(/<s>(.*?)<\/s>/gi, '~~$1~~').replace(/<br\s*\/?>/gi, '  \n')
    .replace(/<img[^>]*>/gi, '[image]').replace(/<[^>]+>/g, '');
  // walk the tags with a small stack (no DOM in the main process)
  const parts = String(html).split(/(<[^>]+>)/), out = []; const lists = []; let line = null, cell = null, row = null, table = null, pre = null, quote = 0;
  const push = t => { if (pre !== null) pre += t; else if (cell !== null) cell += t; else if (line !== null) line += t; else out.push(t); };
  const flushLine = () => { if (line !== null && line.trim()) out.push(line); line = null; };
  let buf = '';
  const flushText = () => { if (buf) { const t = buf; buf = ''; push(t); } };
  for (const part of parts) {
    const tag = /^<(\/?)([a-z0-9]+)([^>]*)>$/i.exec(part);
    if (!tag) { buf += part; continue; }
    const [, close, name0, attrs] = tag, name = name0.toLowerCase();
    if (name === 'ul' || name === 'ol') { flushText(); if (!close) lists.push({ ordered: name === 'ol', n: 0 }); else { lists.pop(); if (!lists.length) out.push(''); } continue; }
    if (name === 'li' && lists.length) {
      flushText();
      if (!close) { if (line !== null) { out.push(line); line = null; } const top = lists[lists.length - 1]; top.n++; const t = /data-checked="(true|false)"/.exec(attrs); line = '  '.repeat(lists.length - 1) + (t ? `- [${t[1] === 'true' ? 'x' : ' '}] ` : top.ordered ? `${top.n}. ` : '- '); }
      else { if (line !== null) { out.push(line); line = null; } }
      continue;
    }
    if (name === 'pre') { flushText(); if (!close) pre = ''; else { out.push('```\n' + unesc(pre.replace(/<[^>]+>/g, '')).replace(/\n+$/, '') + '\n```', ''); pre = null; } continue; }
    if (pre !== null) { buf += part; continue; }
    if (name === 'table') { if (!close) table = []; else { flushText(); if (table.length) { const w = table[0].length; out.push(table.map((r, i) => '| ' + r.join(' | ') + ' |' + (i === 0 ? '\n| ' + Array(w).fill('---').join(' | ') + ' |' : '')).join('\n'), ''); } table = null; } continue; }
    if (name === 'tr' && table) { if (!close) row = []; else { table.push(row); row = null; } continue; }
    if ((name === 'td' || name === 'th') && table) { flushText(); if (!close) cell = ''; else { row.push(inl(cell).replace(/\|/g, '\\|').trim()); cell = null; } continue; }
    if (name === 'blockquote') { flushText(); close ? quote-- : quote++; continue; }
    if (/^h[1-6]$/.test(name) || name === 'p' || name === 'div') {
      if (!close) { flushText(); if (!lists.length && cell === null && table === null) { flushLine(); line = /^h/.test(name) ? '#'.repeat(+name[1]) + ' ' : ''; if (quote && name === 'p') line = '> '; } continue; }
      flushText(); if (cell !== null || lists.length) { continue; }
      if (line !== null) { out.push(inlLine(line)); out.push(''); line = null; } continue;
    }
    if (name === 'hr') { flushText(); out.push('---', ''); continue; }
    buf += part; // inline tags stay in the text until the line is finished
  }
  flushText(); flushLine();
  function inlLine(l) { return l; }
  return out.map(l => typeof l === 'string' ? inlFix(l) : l).join('\n').replace(/\n{3,}/g, '\n\n').trim() + '\n';
  function inlFix(l) { return unesc(inl(l)); }
}

const safe = s => (String(s).replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Untitled').replace(/[. ]+$/, '') || 'Untitled';

/** Write every live page under `dir`. Returns the number of files written. */
function exportAll(db, dir) {
  const pages = db.prepare("SELECT id,title,content,parent_id,section_id,tags,kind,day FROM pages WHERE trashed=0 ORDER BY id").all();
  const sections = Object.fromEntries(db.prepare('SELECT id,name FROM sections').all().map(s => [s.id, s.name]));
  const byId = Object.fromEntries(pages.map(p => [p.id, p]));
  const kids = {}; for (const p of pages) if (p.parent_id != null && byId[p.parent_id]) (kids[p.parent_id] ??= []).push(p);
  fs.mkdirSync(dir, { recursive: true }); let count = 0;
  const used = new Set();
  const uniq = (folder, name) => { let n = name, i = 2; while (used.has(path.join(folder, n).toLowerCase())) n = `${name} (${i++})`; used.add(path.join(folder, n).toLowerCase()); return n; };
  const write = (p, folder) => {
    fs.mkdirSync(folder, { recursive: true });
    const name = uniq(folder, p.kind === 'daily' ? p.day : safe(p.title));
    const tags = String(p.tags || '').split(',').filter(Boolean);
    const head = tags.length ? `Tags: ${tags.map(t => '#' + t).join(' ')}\n\n` : '';
    fs.writeFileSync(path.join(folder, name + '.md'), `# ${p.kind === 'daily' ? p.day : p.title}\n\n${head}${htmlToMd(p.content || '')}`);
    count++;
    if (kids[p.id]) for (const k of kids[p.id]) write(k, path.join(folder, name));
  };
  for (const p of pages) {
    if (p.parent_id != null && byId[p.parent_id]) continue;
    if (p.kind === 'daily') write(p, path.join(dir, 'Daily notes'));
    else write(p, p.section_id != null && sections[p.section_id] ? path.join(dir, safe(sections[p.section_id])) : dir);
  }
  return count;
}

/** Notion adds " 0123456789abcdef0123456789abcdef" to every name. */
const cleanName = n => n.replace(/\s+[0-9a-f]{32}$/i, '').trim();
function walk(dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full)); else if (/\.(md|markdown|txt|html?)$/i.test(e.name)) out.push(full);
  }
  return out;
}
function htmlBody(src) {
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(src); let h = body ? body[1] : src;
  h = h.replace(/<header[\s\S]*?<\/header>/i, '').replace(/<(script|style)[\s\S]*?<\/\1>/gi, '');
  return h.replace(/<(\/?)strong>/gi, '<$1strong>').replace(/<div[^>]*>/gi, '').replace(/<\/div>/gi, '');
}

/** Import every .md/.markdown/.txt/.html file under `dir` as a page; folders become parent pages when a same-named file exists, otherwise a section. */
function importFolder(db, dir) {
  const files = walk(dir); let count = 0;
  const insert = db.prepare('INSERT INTO pages(parent_id,title,content,text,section_id,tags) VALUES(?,?,?,?,?,?)');
  const sec = new Map(), parentOf = new Map(); // folder path -> id
  const rel = f => path.relative(dir, f);
  const stems = new Map(); for (const f of files) stems.set(path.join(path.dirname(f), path.basename(f, path.extname(f))).toLowerCase(), f);
  const ids = new Map();
  const sectionFor = name => {
    if (!sec.has(name)) { const ex = db.prepare('SELECT id FROM sections WHERE name=?').get(name); sec.set(name, ex ? ex.id : Number(db.prepare('INSERT INTO sections(name) VALUES(?)').run(name).lastInsertRowid)); }
    return sec.get(name);
  };
  const make = f => {
    if (ids.has(f)) return ids.get(f);
    const raw = fs.readFileSync(f, 'utf8'), isHtml = /\.html?$/i.test(f);
    let title = cleanName(path.basename(f, path.extname(f))), tags = '';
    let content;
    if (isHtml) {
      const t = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(raw) || /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(raw); if (t && stripTags(t[1])) title = stripTags(t[1]);
      content = htmlBody(raw).replace(/<h1[^>]*>[\s\S]*?<\/h1>/i, '');
    } else {
      let md = raw.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      const fm = /^---\n([\s\S]*?)\n---\n/.exec(md); if (fm) { const tt = /^title:\s*(.+)$/m.exec(fm[1]); if (tt) title = tt[1].replace(/^["']|["']$/g, '').trim(); md = md.slice(fm[0].length); }
      const h = /^[ \t]*#[ \t]+(.+)\n/.exec(md); if (h) { title = h[1].trim(); md = md.slice(h[0].length); }
      const tl = /^\s*Tags:\s*(.+)\n/i.exec(md); if (tl) { tags = ',' + [...new Set([...tl[1].matchAll(/#?([\p{L}\p{N}_-]+)/gu)].map(m => m[1].toLowerCase()))].slice(0, 12).join(',') + ','; md = md.slice(tl[0].length); }
      md = md.replace(/\[([^\]]*)\]\((?!https?:|mailto:|#)[^)]*\.(?:md|html?)\)/gi, (_, t) => t); // links between exported files can't resolve
      content = toHtml(md);
    }
    const folder = path.dirname(f), parentFile = folder !== dir ? stems.get(folder.toLowerCase()) : null;
    let parent = null, section = null;
    if (parentFile && parentFile !== f) parent = make(parentFile);
    else if (folder !== dir) section = sectionFor(cleanName(path.basename(folder)));
    const id = Number(insert.run(parent, title || 'Untitled', content, stripTags(content), parent == null ? section : null, tags).lastInsertRowid);
    ids.set(f, id); count++; return id;
  };
  void rel; void parentOf;
  db.exec('BEGIN'); // all or nothing: a failure half way leaves no half-imported pages
  try { for (const f of files) make(f); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
  return count;
}

module.exports = { htmlToMd, exportAll, importFolder, cleanName };
