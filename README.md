<p align="center">
  <img src="build/icon.png" alt="Memoraine" width="96" height="96">
</p>

<h1 align="center">Memoraine</h1>

<p align="center">
  <b>One calm place for your notes, tasks and time.</b><br>
  A personal desktop app that works offline. No account, no cloud, no tracking.
</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="#what-you-can-do">Features</a> ·
  <a href="#keyboard-shortcuts">Shortcuts</a> ·
  <a href="#use-it-from-claude">Claude</a> ·
  <a href="#build-from-source">Build</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="Memoraine home screen with the page list, today's summary and the Today panel" width="900">
</p>

---

## Why Memoraine

Most note apps want you to sign in, sync to a server and learn a lot of menus. Memoraine keeps everything on your own computer, opens instantly and stays out of the way. Your notes, tasks and calendar live in one place, and your day is always one glance away in the **Today** panel.

- **Private by design.** Everything is stored in one file on your computer. Nothing is uploaded.
- **Works offline.** No internet needed, ever. (Google Calendar sync is optional and read-only.)
- **Calm to look at.** A warm paper theme by day and a soft evening theme by night, with large readable type.
- **Always at hand.** Lives in the tray, and a global shortcut jots a note down from any program.

## What you can do

### Write pages
Pages are rich documents: headings, lists, checklists, quotes, tables, images, and collapsible **toggle lists** (type `> ` and a space). Type `/` on any line to insert a block, or `[[` to link to another page. Pages can have subpages, and everything saves as you type.

<p align="center">
  <img src="docs/screenshots/page.png" alt="A page with headings, a bullet list and toggle lists" width="900">
</p>

### Group pages into sections
Make sections such as **Study** or **Work** in the page list, then drag pages in and out, or use the folder button on a page to move it. Deleting a section never deletes its pages.

### Keep a daily note
Click any day in the **Calendar** and choose *Daily note*. It opens as a full page that does not clutter your page list, and shows that day's events and tasks above it. Days with something written get a dark-green circle, and today is shaded light green. `Ctrl D` jumps straight to today's note.

<p align="center">
  <img src="docs/screenshots/calendar.png" alt="Month calendar with today shaded and days that have a daily note circled" width="900">
</p>

### Plan with tasks and a calendar
Tasks have due dates, priorities and repeats, and can be viewed as a **list** or a **board** (To do, In progress, Done). Events can repeat and can remind you. Anything with a due date also shows up on the calendar.

<p align="center">
  <img src="docs/screenshots/tasks-board.png" alt="Tasks shown as a board with To do, In progress and Done columns" width="900">
</p>

### Never miss a thing
- **Pop-up reminders** appear on the screen you are using, even when Memoraine is closed to the tray and another program is in front. Turn them on or off in Settings.
- **Quick capture:** press `Ctrl Alt N` in any program, type, and press Enter. It saves a task (with an optional due date), or press Tab to switch to a note, which is added to your *Inbox* page.
- **Start with Windows** keeps reminders running in the background.

### Bring in Google Calendar (optional)
Paste your calendar's secret iCal address in *Settings, Google Calendar*. Your events appear in Memoraine (read-only), refresh every 15 minutes, and can pop up a reminder before they start. Repeating events, moved occurrences and time zones are handled.

### Find anything, do anything
Press `Ctrl K` to search pages and tasks. Start with `>` to run an action such as *New page*, *Go to Calendar* or *Switch theme*.

### Comfortable for long days
Pick a serif or sans editor font, three text sizes and four page widths, turn on a 20-20-20 eye-rest reminder, or switch to **Focus mode** for a distraction-free page. Controls are reachable by keyboard and the text meets contrast guidelines in both themes.

<p align="center">
  <img src="docs/screenshots/dark.png" alt="The evening theme" width="900">
</p>

### Safe by default
Deleted pages go to the **Trash** for 30 days, then are removed for good. Use *Empty Trash* to clear it sooner. A copy of your data is backed up daily, and the last 14 are kept.

## Install

**Windows 10 and 11.**

1. Get `Memoraine Setup 0.1.0.exe` (build it yourself, see below).
2. Run it. It installs for your user only and needs no administrator rights. If Memoraine is already running, the installer closes it for you.
3. Open **Memoraine** from the Start menu, and pin it to the taskbar if you like.

The installer is not code-signed, so Windows SmartScreen may warn you the first time. Choose *More info*, then *Run anyway*.

Closing the window hides Memoraine in the tray so reminders keep working. Use **Quit** in the tray menu to exit completely.

Where your data lives: `%APPDATA%\memoraine\memoraine.db` (notes, tasks, events), with daily backups in the `backups` folder next to it.

## Keyboard shortcuts

Press `Ctrl /` inside the app any time to see this list.

| Keys | Does |
| --- | --- |
| `Ctrl K` | Search. Start with `>` to run an action |
| `Ctrl N` | New page |
| `Ctrl D` | Open today's daily note |
| `Ctrl 1` `Ctrl 2` `Ctrl 3` | Home, Tasks, Calendar |
| `Ctrl ,` | Settings |
| `Ctrl J` | Show or hide the Today panel |
| `Ctrl Shift F` | Focus mode (Esc to leave) |
| `Ctrl Alt N` | Quick capture from any program |
| `/` | Insert a block while writing |
| `> ` then space | Start a toggle list |

## Use it from Claude

Memoraine includes an [MCP](https://modelcontextprotocol.io) server, so Claude Code or Claude Desktop can work with your notes. It runs on your computer, reads the same database file, and works whether or not the app is open.

What Claude can do: search and read pages, read and append to daily notes, create pages (optionally in a section), list and add tasks and mark them done, and list and add calendar events. **It cannot delete anything.**

With the installed app, run this once in a terminal (Settings, *Claude Code* shows the exact command for your computer, with a Copy button):

```
claude mcp add memoraine --scope user -e ELECTRON_RUN_AS_NODE=1 -- "C:\Users\<you>\AppData\Local\Programs\Memoraine\Memoraine.exe" "C:\Users\<you>\AppData\Local\Programs\Memoraine\resources\app.asar\electron\mcp.cjs"
```

From a source checkout you can use plain Node instead:

```
claude mcp add memoraine -- node "<project folder>/electron/mcp.cjs"
```

Then try: *"Add a task to Memoraine: send the report, due tomorrow"* or *"Add to today's daily note what we finished"*. The tools are listed in [`electron/mcp.cjs`](electron/mcp.cjs).

## Build from source

You need [Node.js](https://nodejs.org) 22.5 or newer (the app uses its built-in `node:sqlite`).

```bash
npm install
npm start            # build and run the app
npm run electron:dev # run against the Vite dev server (start "npm run dev" first)
npm test             # run the tests
npm run dist         # build the Windows installer into release/
npm run screenshots  # regenerate docs/screenshots from demo data
```

### How it is put together

| Part | Where |
| --- | --- |
| Window, tray, shortcuts, reminders, database access | `electron/main.cjs` |
| Database tables and upgrades, Trash clean-up | `electron/schema.cjs` |
| Pop-up reminders and Google Calendar (iCal) sync | `electron/reminders.cjs`, `electron/ics.cjs` |
| Claude MCP server | `electron/mcp.cjs`, `electron/mcp-tools.cjs` |
| User interface (React 19, TypeScript, TipTap editor) | `src/` |
| Tests (Node's built-in test runner) | `tests/` |

The interface talks to the database only through a small bridge (`electron/preload.cjs`), and there is no network code apart from the optional calendar feed.

## Status

Personal project at version 0.1.0. It is built and used on Windows. Other platforms have not been tried.
