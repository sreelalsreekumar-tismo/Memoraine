// Export every page as a Markdown file (a folder per section / parent page) and import Markdown, HTML or Notion exports.
// The logic is in backup-core.cjs (shared with the phone app); this file only reads and writes the folder.
const fs = require('fs'), path = require('path');
const core = require('./backup-core.cjs');

/** Write every live page under `dir`. Returns the number of files written. */
function exportAll(db, dir) {
  const entries = core.exportEntries(db);
  fs.mkdirSync(dir, { recursive: true });
  for (const e of entries) { const f = path.join(dir, ...e.rel.split('/')); fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, e.text); }
  return entries.length;
}
function walk(dir, from = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...walk(full, from)); else if (core.IS_PAGE.test(e.name)) out.push(path.relative(from, full).split(path.sep).join('/'));
  }
  return out;
}
/** Import every .md/.markdown/.txt/.html file under `dir` as a page. */
function importFolder(db, dir) {
  return core.importEntries(db, walk(dir).map(rel => ({ rel, text: fs.readFileSync(path.join(dir, ...rel.split('/')), 'utf8') })));
}
module.exports = { htmlToMd: core.htmlToMd, exportAll, importFolder, cleanName: core.cleanName };
