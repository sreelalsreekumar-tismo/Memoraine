// Loads src/api.ts in Node with a fake `window` whose native bridge is a real in-memory SQLite database.
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);
export const { migrate } = require('../electron/schema.cjs');

export async function freshApp() {
  const db = new DatabaseSync(':memory:');
  migrate(db);
  const events = [];
  globalThis.window = {
    native: {
      all: async (sql, p = []) => db.prepare(sql).all(...p),
      run: async (sql, p = []) => { const r = db.prepare(sql).run(...p); return { changes: Number(r.changes), id: Number(r.lastInsertRowid) }; },
    },
    dispatchEvent: e => { events.push(e.type); return true; },
    addEventListener() {}, removeEventListener() {},
  };
  globalThis.CustomEvent ??= class { constructor(t, o) { this.type = t; this.detail = o?.detail; } };
  const api = await import('../src/api.ts?' + Math.random()); // new module instance per test
  const q = (sql, p = []) => db.prepare(sql).all(...p);
  const page = (title, extra = {}) => {
    const c = { parent_id: null, section_id: null, trashed: 0, ...extra };
    return Number(db.prepare('INSERT INTO pages(title,parent_id,section_id,trashed) VALUES(?,?,?,?)').run(title, c.parent_id, c.section_id, c.trashed).lastInsertRowid);
  };
  return { api, db, q, page, events };
}
