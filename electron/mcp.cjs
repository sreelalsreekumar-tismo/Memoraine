#!/usr/bin/env node
/** Memoraine MCP server (stdio). Works on the app's database file, whether or not the app is open. */
const path = require('path');
const fs = require('fs');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StdioServerTransport } = require('@modelcontextprotocol/sdk/server/stdio.js');
const { z } = require('zod');
const { migrate } = require('./schema.cjs');
const { create } = require('./mcp-tools.cjs');
const df = require('./datafolder.cjs');
const { markEdited } = require('./store.cjs');

// The app's data folder, or the one the user chose in Settings. Looked up again for every tool call: this program runs as long as the Claude session does,
// and the user can move the data in the meantime. The file is closed again after each call, so the app and the sync tools can replace it.
const userData = path.join(process.env.APPDATA || path.join(require('os').homedir(), 'AppData', 'Roaming'), 'memoraine');
const place = () => (process.env.MEMORAINE_DB ? { file: process.env.MEMORAINE_DB } : df.active(userData));
{ const w = place(); if (!w.shared && !fs.existsSync(w.file)) { console.error(`Memoraine database not found at ${w.file}. Open Memoraine once, or set MEMORAINE_DB.`); process.exit(1); } }
let t = null; // the operations, on the database that is open for the current call
function withData(fn) {
  const w = place();
  if (!fs.existsSync(w.file) || (w.shared && !fs.statSync(w.file).size)) throw new Error(`The Memoraine data is not available right now (${w.file}). Check that the folder or drive is there and has finished syncing.`);
  const db = df.openExisting(w.file);
  try {
    migrate(db); t = create(db);
    const count = () => db.prepare('SELECT total_changes() AS n').get().n, before = count(), out = fn();
    if (w.fallback && count() !== before) markEdited(userData);
    return out;
  } finally { t = null; db.close(); }
}

const server = new McpServer({ name: 'memoraine', version: '0.1.0' });
const reply = v => ({ content: [{ type: 'text', text: typeof v === 'string' ? v : JSON.stringify(v, null, 2) }] });
const tool = (name, description, shape, fn) => server.registerTool(name, { description, inputSchema: shape }, async args => {
  try { return reply(withData(() => fn(args))); } catch (e) { return { isError: true, content: [{ type: 'text', text: e.message }] }; }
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
tool('update_page', 'Rename a page, change its icon, set its tags, favorite it, file it in a section (section name, or null for none), or move it under another page (parent_id, or null for top level).',
  { id: pageId, title: z.string().optional(), icon: z.string().optional(), favorite: z.boolean().optional(), tags: z.array(z.string()).optional().describe('Replace the page tags (words, no #)'), section: z.string().nullable().optional(), parent_id: z.number().int().nullable().optional() }, a => t.updatePage(a.id, a));
tool('trash_page', 'Move a page (and its subpages) to the Trash. Nothing is lost: it can be restored for 30 days.', { id: pageId }, a => t.trashPage(a.id));
tool('restore_page', 'Bring a page back from the Trash.', { id: pageId }, a => t.restorePage(a.id));
tool('update_task', 'Change a task: title, notes, due (YYYY-MM-DD[THH:MM], or null to clear), priority 0-3, repeat, status todo/doing/done (done acts like ticking it).',
  { id: z.number().int(), title: z.string().optional(), notes: z.string().optional(), due: z.string().nullable().optional(), priority: z.number().int().optional(), repeat: z.string().optional(), status: z.enum(['todo', 'doing', 'done']).optional() }, a => t.updateTask(a.id, a));
tool('delete_task', 'Permanently delete a task. This cannot be undone, so only do it when the user clearly asks.', { id: z.number().int() }, a => t.deleteTask(a.id));
const until = z.string().optional().describe('Last day of a repeating event, YYYY-MM-DD; empty for no end');
tool('update_event', 'Change one of the user\'s own calendar events (Google events are read-only). For a repeating event this changes every day of it.',
  { id: z.number().int(), title: z.string().optional(), start: z.string().optional(), end: z.string().nullable().optional(), all_day: z.boolean().optional(), repeat: z.string().optional(), until, reminder: z.number().int().optional() }, a => t.updateEvent(a.id, a));
tool('skip_event_day', 'Remove one day of a repeating event (a holiday, for example) and keep the others, or put a removed day back with restore=true.', { id: z.number().int(), day, restore: z.boolean().optional() }, a => t.skipEventDay(a.id, a.day, a.restore));
tool('delete_event', 'Permanently delete one of the user\'s own calendar events, with all its days when it repeats (for a single day use skip_event_day). This cannot be undone, so only do it when the user clearly asks.', { id: z.number().int() }, a => t.deleteEvent(a.id));
tool('get_daily_note', 'Read the daily note for a date (empty if none yet).', { day }, a => t.getDailyNote(a.day));
tool('append_to_daily_note', 'Add text or Markdown to the daily note for a date, creating the note if needed.', { day, content: z.string() }, a => t.appendDailyNote(a.day, a.content));
// ---- more tools: browsing, tags, sections, templates, trash, lookups, overviews ----
const sectionId = z.number().int().describe('Section id (from list_sections)');
tool('list_pages', 'List pages (not daily notes) with their section, parent, tags and favorite flag. Filter by section name, tag, favorites or parent page.',
  { section: z.string().optional(), tag: z.string().optional(), favorites: z.boolean().optional(), parent_id: z.number().int().nullable().optional().describe('null = top-level pages only'), limit: z.number().int().optional() }, a => t.listPages(a));
tool('list_recent_pages', 'The pages edited most recently, newest first.', { limit: z.number().int().optional() }, a => t.listRecentPages(a.limit));
tool('list_trash', 'Pages in the Trash (restorable with restore_page for 30 days).', {}, () => t.listTrash());
tool('duplicate_page', 'Make a copy of a page next to the original, named "… (copy)".', { id: z.number().int() }, a => t.duplicatePage(a.id));
tool('get_backlinks', 'Pages that link to this page with [[ ]].', { id: z.number().int() }, a => t.getBacklinks(a.id));
tool('list_tags', 'Every tag in use with the number of pages that have it.', {}, () => t.listTags());
tool('rename_tag', 'Rename a tag on every page (merges into the new name if pages already have it).', { from: z.string(), to: z.string() }, a => t.renameTag(a.from, a.to));
tool('set_page_cover', 'Give a page a colour cover: sunrise, ocean, lavender, forest, dusk, slate, sand or rose (empty string removes it).', { id: z.number().int(), cover: z.string() }, a => t.setPageCover(a.id, a.cover));
tool('create_section', 'Create a sidebar section (like Study or Work).', { name: z.string() }, a => t.createSection(a.name));
tool('rename_section', 'Rename a section.', { id: sectionId, name: z.string() }, a => t.renameSection(a.id, a.name));
tool('delete_section', 'Delete a section. Its pages are kept (they move back to the plain page list).', { id: sectionId }, a => t.deleteSection(a.id));
tool('list_templates', 'The page templates the user saved.', {}, () => t.listTemplates());
tool('create_page_from_template', 'Create a new page from a saved template (from list_templates).', { template_id: z.number().int(), title: z.string().optional(), section: z.string().optional() }, a => t.createPageFromTemplate(a.template_id, a));
tool('save_page_as_template', 'Save an existing page as a reusable template.', { id: z.number().int(), name: z.string().optional() }, a => t.savePageAsTemplate(a.id, a.name));
tool('get_task', 'Read one task by id.', { id: z.number().int() }, a => t.getTask(a.id));
tool('search_tasks', 'Find tasks by words in the title or notes. status: open (default), done or all.', { query: z.string(), status: z.enum(['open', 'done', 'all']).optional(), limit: z.number().int().optional() }, a => t.searchTasks(a.query, a));
tool('add_tasks', 'Add several tasks at once (at most 50, all or none). Each has title, optional due (YYYY-MM-DD[THH:MM]), priority 0-3, repeat and notes.',
  { tasks: z.array(z.object({ title: z.string(), due: z.string().optional(), priority: z.number().int().optional(), repeat: z.string().optional(), notes: z.string().optional() })).min(1).max(50) }, a => t.addTasks(a.tasks));
tool('reopen_task', 'Mark a finished task as not done again.', { id: z.number().int() }, a => t.reopenTask(a.id));
tool('skip_task', 'Skip one occurrence of a repeating task (for example a missed day): it is removed and the next one stays on the list.', { id: z.number().int() }, a => t.skipTask(a.id));
tool('get_event', 'Read one calendar event by id.', { id: z.number().int() }, a => t.getEvent(a.id));
tool('search_events', 'Find the user\'s own calendar events by words in the title.', { query: z.string(), limit: z.number().int().optional() }, a => t.searchEvents(a.query, a.limit));
tool('get_agenda', 'One day at a glance: its events, the tasks due that day (plus overdue ones when it is today) and a preview of its daily note.', { day }, a => t.getAgenda(a.day));
tool('get_overview', 'Counts for a quick summary: pages, open and overdue tasks, due today, events today, tags, templates.', {}, () => t.getOverview());
tool('list_tasks', 'List tasks. filter: open (default), today, overdue, done or all.', { filter: z.enum(['open', 'today', 'overdue', 'done', 'all']).optional(), limit: z.number().int().optional() }, a => t.listTasks(a));
tool('add_task', 'Add a task. due is YYYY-MM-DD (optionally with THH:MM); priority 0-3; repeat daily, weekdays, weekends, weekly, monthly, yearly or chosen days like days:1,3,5 (0 = Sunday ... 6 = Saturday).',
  { title: z.string(), due: z.string().optional(), priority: z.number().int().optional(), repeat: z.string().optional(), notes: z.string().optional() }, a => t.addTask(a));
tool('complete_task', 'Mark a task done. A repeating task gets its next copy automatically.', { id: z.number().int() }, a => t.completeTask(a.id));
const nudgeTimes = z.array(z.string()).min(1).describe('Times of day as HH:MM, for example ["11:00","16:30"]'), nudgeDays = z.string().optional().describe('daily, weekdays, weekends or chosen days like days:1,3,5 (0 = Sunday ... 6 = Saturday)');
tool('list_nudges', 'List the nudges: small pop-ups at fixed times (snacks, water, a break) that need no ticking off and are not in the calendar.', {}, () => t.listNudges());
tool('add_nudge', 'Add a nudge: a pop-up at one or more times a day, every day unless repeat says otherwise. Use this instead of a repeating task when there is nothing to mark as done.',
  { title: z.string(), times: nudgeTimes, repeat: nudgeDays, icon: z.string().optional().describe('One emoji') }, a => t.addNudge(a));
tool('update_nudge', 'Change a nudge, or switch it on or off (active).', { id: z.number().int(), title: z.string().optional(), times: nudgeTimes.optional(), repeat: nudgeDays, icon: z.string().optional(), active: z.boolean().optional() }, a => t.updateNudge(a.id, a));
tool('delete_nudge', 'Permanently delete a nudge. To pause it, use update_nudge with active=false.', { id: z.number().int() }, a => t.deleteNudge(a.id));
tool('list_events', 'List calendar events (including repeats and Google events) from one date to another, at most a year.', { from: day, to: day }, a => t.listEvents(a.from, a.to));
tool('add_event', 'Add a calendar event. start is YYYY-MM-DD or YYYY-MM-DDTHH:MM; reminder minutes before (-1 for none).',
  { title: z.string(), start: z.string(), end: z.string().optional(), all_day: z.boolean().optional(), repeat: z.string().optional(), until, reminder: z.number().int().optional() }, a => t.addEvent(a));

server.connect(new StdioServerTransport());
