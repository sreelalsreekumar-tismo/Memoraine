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
tool('search_pages', 'Search notes by title or text. Returns ids, titles, sections and a short snippet.', { query: z.string(), limit: z.number().int().optional() }, a => t.searchPages(a.query, a.limit));
tool('get_page', 'Read one page by id as plain text.', { id: z.number().int() }, a => t.getPage(a.id));
tool('create_page', 'Create a note. Content may be plain text or simple Markdown (# headings, - bullets). Give a section name to file it there (created if missing).',
  { title: z.string(), content: z.string().optional(), section: z.string().optional(), parent_id: z.number().int().optional().describe('Make it a subpage of this page') }, a => t.createPage(a));
tool('append_to_page', 'Add text or Markdown to the end of an existing page.', { id: z.number().int(), content: z.string() }, a => t.appendToPage(a.id, a.content));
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
