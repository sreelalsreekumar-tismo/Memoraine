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
- **Calm to look at.** It looks like a paper planner: ink on plain paper (Light) or a deep blue night version (Night), or Auto to follow your computer's setting, with large readable type.
- **Always at hand.** Lives in the tray, and a global shortcut jots a note down from any program.

## What you can do

### Write pages
Pages are rich documents: headings, lists, checklists, quotes, tables, images, and collapsible **toggle lists** (type `> ` and a space). Type `/` on any line to insert a block, or `[[` to link to another page. Pages can have subpages, and everything saves as you type. Hover any block and drag the dots on its left (or press Ctrl+Shift+Up / Down) to move it, including into or out of a toggle or list.

<p align="center">
  <img src="docs/screenshots/page.png" alt="A page with headings, a to-do list, a bullet list and a quote" width="900">
</p>

### Group pages into sections
Make sections such as **Study** or **Work** in the page list, then drag pages in and out, or use the folder button on a page to move it. Deleting a section never deletes its pages.

### Keep a daily note
Click any day in the **Calendar** and choose *Daily note*. It opens as a full page that does not clutter your page list, and shows that day's events and tasks above it. Days with something written get a dark-green circle, and today is shaded light green. `Ctrl D` jumps straight to today's note.

<p align="center">
  <img src="docs/screenshots/calendar.png" alt="Month calendar with today shaded and circled, and events in colour" width="900">
</p>

### Plan with tasks and a calendar
Tasks have due dates, priorities and repeats, and can be viewed as a **list** or a **board** (To do, In progress, Done). Events can repeat and can remind you. A repeating event can have an end date, and you can remove a single day of it (a holiday, for example) and put it back later. Anything with a due date also shows up on the calendar.

<p align="center">
  <img src="docs/screenshots/tasks-board.png" alt="Tasks shown as a board with To do, In progress and Done columns" width="900">
</p>

### Never miss a thing
- **Done, from the pop-up.** A task's pop-up has a *Done* button: it ticks the task without opening Memoraine (a repeating task gets its next date), and *Undo* stays for a few seconds in case it was a slip. A task you have just added does not pop up at that moment: with a time it reminds you at its time, with only a date it stays quiet that day if your reminder time has passed.
- **Pop-up reminders** appear on the screen you are using, even when Memoraine is closed to the tray and another program is in front. Turn them on or off in Settings.
- **Tasks with a time** remind you like Google Calendar does: pick a date and a time when adding a task and a pop-up shows 10 minutes before (change this in Settings). A task with only a date reminds you at 9:00 that day (you can change that time in Settings too).
- **Nudges** are small pop-ups for things you do not need to tick off, such as snacks, water or a short walk. They sit at the top of Tasks: give one a name, an icon, one or more times and its days, and switch it on or off when you like. They pop up and go away by themselves, and stay out of your task list, calendar and morning brief. One you missed is not repeated.
- **Quick capture:** press `Ctrl Alt N` in any program, type, and press Enter. It saves a task (with an optional due date), or press Tab to switch to a note, which is added to your *Inbox* page.
- **Start with Windows** keeps reminders running in the background.

### Bring in Google Calendar (optional)
Your Google events appear in Memoraine next to your own, read-only, and can pop up a reminder before they start. Memoraine reads a private calendar address, so there is no Google sign-in and no password is stored. See [Connect Google Calendar](#connect-google-calendar) below.

### Find anything, do anything
Press `Ctrl K` to search pages and tasks. Start with `>` to run an action such as *New page*, *Go to Calendar* or *Switch theme*.

### Comfortable for long days
Pick a serif or sans editor font, three text sizes and four page widths, turn on a 20-20-20 eye-rest reminder, or switch to **Focus mode** for a distraction-free page. Controls are reachable by keyboard and the text meets contrast guidelines in both themes.

<p align="center">
  <img src="docs/screenshots/dark.png" alt="The Night theme" width="900">
</p>

### Safe by default
Deleted pages go to the **Trash** for 30 days, then are removed for good. Use *Empty Trash* to clear it sooner. A copy of your data is backed up daily, and the last 14 are kept.

## Install

**Windows 10 and 11.**

1. Get `Memoraine Setup 0.1.0.exe` (build it yourself, see below).
2. Run it. It installs for your user only and needs no administrator rights. If Memoraine is already running, the installer closes it for you.
3. Open **Memoraine** from the Start menu, and pin it to the taskbar if you like.

On a first install **Start with Windows** is turned on, so Memoraine starts quietly in the tray and reminders work from the first day. Turn it off any time in Settings, System.

The installer is not code-signed, so Windows SmartScreen may warn you the first time. Choose *More info*, then *Run anyway*.

Closing the window hides Memoraine in the tray so reminders keep working. Use **Quit** in the tray menu to exit completely.

Where your data lives: `%APPDATA%\memoraine\memoraine.db` (notes, tasks, events), with daily backups in the `backups` folder next to it.

## Settings

Open **Settings** from the side bar (or `Ctrl ,`), or with the gear at the top of Home on the phone. It shows one section at a time; pick one from the list. Changes apply at once.

| Section | What you can set |
| --- | --- |
| **Appearance** | Theme (Light, Night, or Auto, which follows your computer's light or dark setting), editor font (Serif or Sans), text size (Small, Medium, Large), page width (Narrow, Normal, Wide, Full) and labels under the side bar icons |
| **Wellbeing** | An eye-rest reminder every 20 minutes (look at something 20 feet away for 20 seconds) |
| **Reminders** | Pop-up reminders on or off (also in the tray menu), and how early a task with a time reminds you (at the time, or 5, 10, 15 or 30 minutes before), and the time of day a date-only task reminds you (default 9:00) |
| **Google Calendar** | Connect, update now, disconnect, and how early Google events remind you |
| **Claude Code** | The command that lets Claude work with your notes (see [Use it from Claude](#use-it-from-claude)) |
| **System** | Start with Windows, so reminders run in the background |
| **Shortcuts** | The full list of keyboard shortcuts |

## Connect Google Calendar

This is optional and read-only: Memoraine can show your Google events but never changes them.

**1. Copy your private calendar address**

1. Open [Google Calendar](https://calendar.google.com) in a browser on a computer.
2. Under *My calendars* on the left, hover over the calendar you want, click the three dots, and choose **Settings and sharing**.
3. Scroll to **Integrate calendar** and copy **Secret address in iCal format**. It is a long link ending in `basic.ics`.

> Treat this link like a password. Anyone who has it can read your calendar. If it leaks, press *Reset* next to it in Google Calendar to make a new one.

**2. Connect it in Memoraine**

1. Open **Settings**, then **Google Calendar**.
2. Paste the link and press **Connect**.
3. Your events appear in the Calendar, in the Today panel and in *Next up*.

**What to expect**

- Events refresh automatically every 15 minutes and once when the app starts. Press **Update now** to refresh straight away.
- Repeating events, single changed occurrences, cancelled events and time zones are handled. Events from about a month ago to about a year ahead are shown.
- **Join a meeting:** when an event has a Google Meet, Zoom, Teams or Webex link, a **Join** button shows in the Today panel, the calendar and the reminder pop-up. It opens the meeting in your browser.
- Google events open in a read-only window. To change one, edit it in Google Calendar.
- **Pop-up before Google events** lets you choose Off, At start, or 5, 10 (the default), 15 or 30 minutes before. The setting applies to events already synced and to new ones.
- If the link is wrong or the network is down, Settings shows the problem and keeps your last good calendar.
- **Disconnect** removes the link and all Google events from Memoraine. Your Google calendar is not touched.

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

What Claude can do:

- **Read:** search pages, read a page as text or as the editor's HTML, read daily notes, list tasks and calendar events.
- **Write:** create pages (optionally in a section or under another page), add to the start or end of a page, after a given heading, or **inside a toggle**, replace a page's body, and fix existing text. Content can be **Markdown**: headings, **bold**, *italic*, `code`, links, bullet, numbered and task lists (nested), tables, code blocks and `> Toggle` blocks (indent the lines under it by two spaces to put them inside).
- **Organise:** rename, favorite, file in a section or move a page, change tasks and events, tick tasks off.
- **Edit by block:** `get_page_blocks` lists a page as blocks with ids (headings, paragraphs, lists, toggles, tables) and their nesting. Then `insert_blocks` adds Markdown inside a block (such as a toggle) or before / after any block, `update_block` changes one block's text, `move_blocks` moves blocks into a toggle or elsewhere (cut, not copied), and `delete_block` removes one and hands back what it removed so it can be put back. A wrong block id gives a clear error and changes nothing. Block ids are positions, so Claude reads them again after each change.
- **Beyond text:** make, read and change the **databases** on a page by column name (`add_database`, `get_databases`, `update_database`: rows, columns, board view, sort, filters), add a picture from your computer (`add_image`, or as a cover with `set_page_cover`), tick a to-do or fold a toggle (`set_block_state`; a to-do that is also a task takes the task along), and rework a single table or callout (`get_block`, `replace_block`). `get_format_guide` tells Claude how to write callouts, page links, dates and linked to-dos.
- **Around the app (68 tools in all):** `list_pages`, `list_recent_pages`, `get_backlinks`, `duplicate_page`, `set_page_cover`, `list_trash`; tags (`list_tags`, `rename_tag`); sections (`create_section`, `rename_section`, `delete_section`); templates (`list_templates`, `create_page_from_template`, `save_page_as_template`, `delete_template`); daily notes (`list_daily_notes`, also to search them); tasks (`get_task`, `search_tasks`, `add_tasks`, `reopen_task`, `skip_task`; repeats can be `weekdays`, `weekends` or `days:1,3,5`); events (`get_event`, `search_events`, `skip_event_day` to remove one day of a repeating event, and the colours from the app); reminder settings (`get_settings`, `update_settings`); nudges (`list_nudges`, `add_nudge`, `update_nudge`, `delete_nudge`); and day / app summaries (`get_agenda`, `get_overview`). There is deliberately no tool that deletes a page for good or empties the Trash.
- **Remove:** pages go to the **Trash** (you can restore them for 30 days). Claude can also delete a single task, event or nudge when you ask it to. It cannot delete a page for good or empty the Trash, and Google events stay read-only.
- **Left to you:** the theme and look, Start with Windows, the Google Calendar link, where your data is kept, and Export / Import are changed in Settings only.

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
npm test             # run the tests (fast, no window)
npm run test:e2e     # build, then drive the real app: buttons, tabs, pickers, pages
npm run dist         # build the Windows installer into release/
```

### How it is put together

| Part | Where |
| --- | --- |
| Window, tray, shortcuts, reminders, database access | `electron/main.cjs` |
| Database tables and upgrades, Trash clean-up | `electron/schema.cjs` |
| Pop-up reminders and Google Calendar (iCal) sync | `electron/reminders.cjs`, `electron/ics.cjs` |
| Claude MCP server | `electron/mcp.cjs`, `electron/mcp-tools.cjs`, `electron/mcp-extra.cjs`, `electron/mcp-content.cjs` |
| User interface (React 19, TypeScript, TipTap editor) | `src/` |
| Tests (Node's built-in test runner) | `tests/` |

The interface talks to the database only through a small bridge (`electron/preload.cjs`), and there is no network code apart from the optional calendar feed.

## Status

Personal project at version 0.1.0. It is built and used on Windows. Other platforms have not been tried.

## Phone app (Android)

The phone app is the same interface in a phone-sized layout (a tab bar at the bottom), wrapped as an Android app with [Capacitor](https://capacitorjs.com). It is a separate, fully offline app: its notes, tasks and events live in a SQLite database inside the phone (the same tables as on the computer, through sql.js) and nothing is sent anywhere.

- **Reminders:** the next two weeks of task and event reminders are handed to Android as local notifications, so they ring with the app closed. They are planned again whenever you change a task or event, or open the app.
- **Moving notes between phone and computer:** Settings → Backup → *Export all pages* on the phone shares a `.zip` of Markdown files (the same layout as the computer's export). Unzip it on the computer and use *Import* there. *Import* on the phone takes a `.zip`, or `.md`, `.html` and `.txt` files, from the computer's export or a Notion export.
- **Left out on the phone:** Google Calendar link, Claude Code, start with Windows and keyboard shortcuts.

Building the app needs the Android tools on the computer (JDK 17 and the Android SDK, for example by installing Android Studio):

```
npm run mobile:sync     # build the interface and copy it into the Android project
npm run mobile:apk      # make android/app/build/outputs/apk/debug/app-debug.apk
```

Copy the `.apk` to the phone and open it (allow installing from this source when Android asks). To work on it in Android Studio: `npx cap open android`. The code is in `src/mobile/` (database, reminders, zip) and `android/`; `e2e/mobile.test.mjs` runs the phone layout in a browser.

### Same notes on the computer and the phone

Settings → Backup → *Where your data is kept* (on both apps) lets you pick a folder for the database file instead of the default. On the computer, pick a folder that Google Drive, OneDrive or Dropbox keeps in sync; on the phone, pick the same folder if Android offers it (see below). Both then open the same notes. The default stays as it was until you change it, and *Use the default* goes back.

- Moving the data there copies it first; if the folder already has Memoraine data you choose between using it and replacing it with this device's data. What was replaced is kept: in the `backups` folder on the computer, or next to the data file when the phone replaced it. If the phone uses the data of a folder, its own notes are set aside and *Use the default* offers them again.
- It is one shared file, not a merge: **use one device at a time** and let the sync finish before opening the other. The device you are working on marks the data as open (a `memoraine.lock` file) while its window or app is on screen, and Memoraine warns if another device has it open. The computer app picks up changes made by another device within a few seconds; the phone reloads them when you open the app.
- If the phone has changes that are not in the folder yet and another device changed the file too, the phone asks which version to use and keeps the other one in the folder as a separate file. On the computer, a page changed in two places at once is merged, or the other version is kept as its own page.
- Use the same version of Memoraine on every device that shares the data. An older version still opens it, but shows no nudges and ignores end dates and removed days, so those events keep appearing there.
- In a shared folder the computer app keeps everything in the one file (no `-wal` / `-shm` files, which sync tools mishandle) and opens it only for the moment it reads or writes, so the sync tool can replace it. It still keeps its own daily backups of the file on the computer.
- If the folder or the file is not there at the start, the computer app waits for it (a cloud drive can appear a little later than the app), then asks. You can go on with this computer's own copy, which may be older; what you change in it is offered to the folder once that is back.
- The Claude helper follows the same choice, also when you change it while the helper is running.
- On the phone the folder is chosen with Android's folder picker (`android/.../SafFolderPlugin.java`). It lists only the cloud apps that let other apps use a whole folder, so yours may be missing or refuse. In that case pick a folder on the phone and let a separate folder-sync app keep it in step with your cloud storage. None of this has been run on a real phone yet, so the first thing to check once the app is built is which folders can be picked and written to.
