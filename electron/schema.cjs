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
  // daily notes are pages with kind='daily' and a day; one per day, hidden from the page lists
  addColumn('pages', "kind TEXT DEFAULT ''");
  addColumn('pages', 'day TEXT');
  db.exec("CREATE UNIQUE INDEX IF NOT EXISTS pages_daily ON pages(day) WHERE kind='daily'");
  // sections group top-level pages in the sidebar (Study, Work...)
  addColumn('pages', 'section_id INTEGER');
}
module.exports = { migrate };
