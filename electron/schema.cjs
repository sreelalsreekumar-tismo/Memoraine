/** Creates the tables and applies every migration. Shared by the app and the tests. */
function migrate(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS pages(
      id INTEGER PRIMARY KEY AUTOINCREMENT, parent_id INTEGER, title TEXT NOT NULL DEFAULT '',
      icon TEXT DEFAULT '', content TEXT DEFAULT '', text TEXT DEFAULT '',
      favorite INTEGER DEFAULT 0, trashed INTEGER DEFAULT 0,
      created_at TEXT DEFAULT CURRENT_TIMESTAMP, updated_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS tasks(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, notes TEXT DEFAULT '',
      due TEXT, priority INTEGER DEFAULT 0, status TEXT DEFAULT 'todo', repeat TEXT DEFAULT '',
      parent_id INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE TABLE IF NOT EXISTS events(
      id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, start TEXT NOT NULL, end TEXT,
      all_day INTEGER DEFAULT 0, color TEXT DEFAULT '#2383e2', reminder INTEGER DEFAULT 10, repeat TEXT DEFAULT '');
    CREATE TABLE IF NOT EXISTS sections(
      id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL DEFAULT '', open INTEGER DEFAULT 1);
  `);
  // subpages of a trashed page used to stay visible: move them into the trash with it (2 = trashed with its parent)
  for (let i = 0; i < 50; i++) if (!Number(db.prepare('UPDATE pages SET trashed=2 WHERE trashed=0 AND parent_id IN (SELECT id FROM pages WHERE trashed>0)').run().changes)) break;
  const addColumn = (table, col) => { try { db.exec(`ALTER TABLE ${table} ADD COLUMN ${col}`); } catch { /* column already there */ } };
  addColumn('events', "ext TEXT DEFAULT ''");
  addColumn('events', "until TEXT DEFAULT ''"); // last day of a repeating event ('' = no end)
  addColumn('events', "skip TEXT DEFAULT ''"); // days removed from a repeating event, like 2026-12-25,2027-01-01
  addColumn('events', "feed TEXT DEFAULT ''"); // which linked calendar an event came from, so two computers with different calendars can share one file
  addColumn('events', "link TEXT DEFAULT ''"); // where to join it online (Google Meet, Zoom…), taken from the linked calendar
  addColumn('tasks', "anchor TEXT DEFAULT ''"); // the day a repeating task series started on (so a monthly one on the 31st returns to the 31st)
  // daily notes are pages with kind='daily' and a day; one per day, hidden from the page lists
  addColumn('pages', "kind TEXT DEFAULT ''");
  addColumn('pages', 'day TEXT');
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS pages_daily ON pages(day) WHERE kind='daily'");
  // sections group top-level pages in the sidebar (Study, Work...)
  addColumn('pages', 'section_id INTEGER');
  // when a page was moved to the Trash, so it can be removed after 30 days. Pages already there start their 30 days now.
  addColumn('pages', 'trashed_at TEXT');
  db.exec('UPDATE pages SET trashed_at=CURRENT_TIMESTAMP WHERE trashed>0 AND trashed_at IS NULL');
  // a cover (a colour band or a picture) and tags on pages; ready-made page layouts the user saved
  addColumn('pages', "cover TEXT DEFAULT ''");
  addColumn('pages', "tags TEXT DEFAULT ''");
  db.exec("CREATE TABLE IF NOT EXISTS templates(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, icon TEXT DEFAULT '', content TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
  // small pop-ups at fixed times, with nothing to tick off (see nudges.cjs)
  db.exec("CREATE TABLE IF NOT EXISTS nudges(id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT NOT NULL, icon TEXT DEFAULT '', times TEXT NOT NULL DEFAULT '', repeat TEXT DEFAULT 'daily', active INTEGER DEFAULT 1, created_at TEXT DEFAULT CURRENT_TIMESTAMP)");
  // an earlier version kept a copy-history of pages; that feature is gone, so remove what it left behind
  db.exec('DROP TRIGGER IF EXISTS pages_history; DROP TRIGGER IF EXISTS pages_history_gone; DROP TABLE IF EXISTS page_versions;');
}

/** Permanently remove pages that have been in the Trash for more than `days` days, with their subpages. Returns how many pages were removed. */
function purgeTrash(db, days = 30) {
  const r = db.prepare(`WITH RECURSIVE gone(id) AS (
      SELECT id FROM pages WHERE trashed=1 AND trashed_at IS NOT NULL AND trashed_at <= datetime('now', ?)
      UNION ALL SELECT p.id FROM pages p JOIN gone g ON p.parent_id=g.id WHERE p.trashed>0)
    DELETE FROM pages WHERE id IN (SELECT id FROM gone)`).run(`-${days} days`);
  return Number(r.changes);
}
module.exports = { migrate, purgeTrash };
