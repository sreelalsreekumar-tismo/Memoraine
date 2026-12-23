/** Creates the tables and applies every migration. Shared by the app and the tests. */
function migrate(db) {
  db.exec(`
    PRAGMA journal_mode = WAL;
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
  addColumn('tasks', 'spent INTEGER DEFAULT 0'); // minutes spent in focus sessions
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
  // page history: the content a page had before an editing burst (at most one snapshot per 10 minutes, 50 kept). Claude's edits always snapshot first (source 'claude').
  db.exec(`
    CREATE TABLE IF NOT EXISTS page_versions(
      id INTEGER PRIMARY KEY AUTOINCREMENT, page_id INTEGER NOT NULL, title TEXT DEFAULT '', content TEXT DEFAULT '',
      source TEXT DEFAULT 'edit', saved_at TEXT, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
    CREATE INDEX IF NOT EXISTS page_versions_page ON page_versions(page_id, id);
    CREATE TRIGGER IF NOT EXISTS pages_history BEFORE UPDATE OF content ON pages
    WHEN OLD.content IS NOT NEW.content AND length(COALESCE(OLD.content,''))>0
      AND NOT EXISTS (SELECT 1 FROM page_versions WHERE page_id=OLD.id AND created_at > datetime('now','-10 minutes'))
    BEGIN
      INSERT INTO page_versions(page_id,title,content,source,saved_at) VALUES(OLD.id,OLD.title,OLD.content,'edit',OLD.updated_at);
      DELETE FROM page_versions WHERE page_id=OLD.id AND id NOT IN (SELECT id FROM page_versions WHERE page_id=OLD.id ORDER BY id DESC LIMIT 50);
    END;
    CREATE TRIGGER IF NOT EXISTS pages_history_gone AFTER DELETE ON pages BEGIN DELETE FROM page_versions WHERE page_id=OLD.id; END;
  `);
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
