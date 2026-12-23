#!/usr/bin/env node
/** Memoraine MCP server (stdio). Works on the app's database file, whether or not the app is open. */
const path = require('path');
const fs = require('fs');
const { DatabaseSync } = require('node:sqlite');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { migrate } = require('./schema.cjs');
const { create } = require('./mcp-tools.cjs');

const file = process.env.MEMORAINE_DB || path.join(process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming'), 'memoraine', 'memoraine.db');
if (!fs.existsSync(file)) { console.error(`Memoraine database not found at ${file}. Open Memoraine once, or set MEMORAINE_DB.`); process.exit(1); }
const db = new DatabaseSync(file);
db.exec('PRAGMA busy_timeout = 5000'); // the app may be writing at the same moment
migrate(db);
const t = create(db);

const server = new McpServer({ name: 'memoraine', version: '0.1.0' });
const reply = v => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const tool = (name, description, shape, fn) => server.registerTool(name, { description, inputSchema: shape }, async args => {
  try { return reply(fn(args)); } catch (e) { return { isError: true, content: [{ type: 'text', text: e.message }] }; }
});
const day = z.string().describe('Date as YYYY-MM-DD');

tool('list_sections', 'List the sidebar sections (like Study or Work) with their page counts.', {}, () => t.listSections());
tool('search_pages', 'Search notes by title or text (or by tag: "#project"). Returns ids, titles, sections, tags and a short snippet.', { query: z.string(), limit: z.number().int().optional() }, a => t.searchPages(a.query, a.limit));
tool('get_page', 'Read one page by id as plain text.', { id: z.number().int() }, a => t.getPage(a.id));
tool('create_page', 'Create a note. Content may be plain text or simple Markdown (# headings, - bullets). Give a section name to file it there (created if missing).',
  { title: z.string(), content: z.string().optional(), section: z.string().optional(), parent_id: z.number().int().optional().describe('Make it a subpage of this page') }, a => t.createPage(a));
tool('append_to_page', 'Add text or Markdown to the end of an existing page.', { id: z.number().int(), content: z.string() }, a => t.appendToPage(a.id, a.content));
const pageId = z.number().int().describe('Page id (from search_pages, get_daily_note or create_page)');
tool('get_page_content', 'Read a page as plain text (default) or as the editor\'s HTML (format "html": shows toggles, tables, task lists). Use html before editing structure.', { id: pageId, format: z.enum(['text', 'html']).optional() }, a => t.getPageContent(a.id, a.format));
tool('replace_page_content', 'Replace the whole body of a page. content is Markdown (default) or the editor\'s HTML (format "html"). Read the page first and keep what should stay.', { id: pageId, content: z.string(), format: z.enum(['markdown', 'html']).optional() }, a => t.replacePageContent(a.id, a.content, a.format));
tool('edit_page_text', 'Change existing text on a page: replace `find` with `replacement` (the first match, or every match with all=true). Only text is changed, never structure.', { id: pageId, find: z.string(), replacement: z.string(), all: z.boolean().optional() }, a => t.editPageText(a.id, a.find, a.replacement, a.all));
tool('insert_into_page', 'Add Markdown to a page at the start or end (position), after the block whose text matches `after`, or INSIDE the toggle whose heading matches `toggle` (the toggle is opened). Existing content is kept.',
  { id: pageId, content: z.string(), position: z.enum(['start', 'end']).optional(), after: z.string().optional().describe('Text of the paragraph or heading to insert after'), toggle: z.string().optional().describe('Heading of the toggle to insert into') }, a => t.insertIntoPage(a.id, a.content, a));
const blockId = z.string().describe('Block id from get_page_blocks, like "2" or "2.0.1"');
tool('get_page_blocks', 'List a page as blocks with ids: each block has id, type (heading, paragraph, list, list_item, toggle, table, code...), text and nested children. Use the ids with the block tools. Ids are positions: read them again after every change.', { id: pageId }, a => t.getPageBlocks(a.id));
tool('insert_blocks', 'Add Markdown inside a block (where "inside", e.g. a toggle, at its end or start), or "before"/"after" any block. Existing content is kept. Use format "html" to put back something removed by delete_block.',
  { id: pageId, block: blockId, content: z.string(), where: z.enum(['inside', 'before', 'after']).optional(), position: z.enum(['start', 'end']).optional().describe('For where=inside: start or end (default end)'), format: z.enum(['markdown', 'html']).optional() }, a => t.insertBlocks(a.id, a.block, a.content, a));
tool('update_block', 'Change the text of one block (paragraph, heading, list item or toggle heading). text may use **bold**, *italic*, `code` and links. expect (optional) is text the block must contain, as a safety check.',
  { id: pageId, block: blockId, text: z.string(), expect: z.string().optional() }, a => t.updateBlock(a.id, a.block, a.text, a.expect));
tool('move_blocks', 'Move one or more blocks (cut, not copied) into a toggle or to before/after another block. List items can only go next to other list items.',
  { id: pageId, blocks: z.array(blockId).min(1), to: blockId.describe('The block to move them into or next to'), where: z.enum(['inside', 'before', 'after']).optional(), position: z.enum(['start', 'end']).optional() }, a => t.moveBlocks(a.id, a.blocks, a.to, a));
tool('delete_block', 'Remove one block from a page. Returns undo_html: pass it to insert_blocks with format "html" to put it back. expect (optional) is text the block must contain, as a safety check.',
  { id: pageId, block: blockId, expect: z.string().optional() }, a => t.deleteBlock(a.id, a.block, a.expect));
tool('list_page_versions', 'List older copies of a page (made automatically, and before every change Claude makes). Use restore_page_version to bring one back.', { id: pageId }, a => t.listPageVersions(a.id));
tool('restore_page_version', 'Bring an older copy of a page back. The current text is kept as a version first, so this can be undone too.', { id: pageId, version: z.number().int().describe('Version id from list_page_versions') }, a => t.restorePageVersion(a.id, a.version));
tool('update_page', 'Rename a page, change its icon, set its tags, favorite it, file it in a section (section name, or null for none), or move it under another page (parent_id, or null for top level).',
  { id: pageId, title: z.string().optional(), icon: z.string().optional(), favorite: z.boolean().optional(), tags: z.array(z.string()).optional().describe('Replace the page tags (words, no #)'), section: z.string().nullable().optional(), parent_id: z.number().int().nullable().optional() }, a => t.updatePage(a.id, a));
tool('trash_page', 'Move a page (and its subpages) to the Trash. Nothing is lost: it can be restored for 30 days.', { id: pageId }, a => t.trashPage(a.id));
tool('restore_page', 'Bring a page back from the Trash.', { id: pageId }, a => t.restorePage(a.id));
tool('update_task', 'Change a task: title, notes, due (YYYY-MM-DD[THH:MM], or null to clear), priority 0-3, repeat, status todo/doing/done (done acts like ticking it).',
  { id: z.number().int(), title: z.string().optional(), notes: z.string().optional(), due: z.string().nullable().optional(), priority: z.number().int().optional(), repeat: z.string().optional(), status: z.enum(['todo', 'doing', 'done']).optional() }, a => t.updateTask(a.id, a));
tool('delete_task', 'Permanently delete a task. This cannot be undone, so only do it when the user clearly asks.', { id: z.number().int() }, a => t.deleteTask(a.id));
tool('update_event', 'Change one of the user\'s own calendar events (Google events are read-only).',
  { id: z.number().int(), title: z.string().optional(), start: z.string().optional(), end: z.string().nullable().optional(), all_day: z.boolean().optional(), repeat: z.string().optional(), reminder: z.number().int().optional() }, a => t.updateEvent(a.id, a));
tool('delete_event', 'Permanently delete one of the user\'s own calendar events. This cannot be undone, so only do it when the user clearly asks.', { id: z.number().int() }, a => t.deleteEvent(a.id));
tool('get_daily_note', 'Read the daily note for a date (empty if none yet).', { day }, a => t.getDailyNote(a.day));
tool('append_to_daily_note', 'Add text or Markdown to the daily note for a date, creating the note if needed.', { day, content: z.string() }, a => t.appendDailyNote(a.day, a.content));
tool('list_tasks', 'List tasks. filter: open (default), today, overdue, done or all.', { filter: z.enum(['open', 'today', 'overdue', 'done', 'all']).optional(), limit: z.number().int().optional() }, a => t.listTasks(a));
tool('add_task', 'Add a task. due is YYYY-MM-DD (optionally with THH:MM); priority 0-3; repeat daily/weekly/monthly/yearly.',
  { title: z.string(), due: z.string().optional(), priority: z.number().int().optional(), repeat: z.string().optional(), notes: z.string().optional() }, a => t.addTask(a));
tool('complete_task', 'Mark a task done. A repeating task gets its next copy automatically.', { id: z.number().int() }, a => t.completeTask(a.id));
tool('list_events', 'List calendar events (including repeats and Google events) from one date to another, at most a year.', { from: day, to: day }, a => t.listEvents(a.from, a.to));
tool('add_event', 'Add a calendar event. start is YYYY-MM-DD or YYYY-MM-DDTHH:MM; reminder minutes before (-1 for none).',
  { title: z.string(), start: z.string(), end: z.string().optional(), all_day: z.boolean().optional(), repeat: z.string().optional(), reminder: z.number().int().optional() }, a => t.addEvent(a));

server.connect(new StdioServerTransport());
