import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
const require = createRequire(import.meta.url);
const { migrate } = require('../electron/schema.cjs');
const { htmlToMd, exportAll, importFolder, cleanName } = require('../electron/backup.cjs');
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'mem-backup-'));
const fresh = () => { const db = new DatabaseSync(':memory:'); migrate(db); return db; };

test('htmlToMd: headings, lists, tasks, code, tables, quotes, links', () => {
  const md = htmlToMd('<h2>Plan</h2><p>a <strong>b</strong> &amp; <a href="https://x.io">site</a></p><ul><li><p>x</p><ul><li><p>y</p></li></ul></li></ul><ul data-type="taskList"><li data-checked="true"><label></label><div><p>done</p></div></li></ul><pre><code>a&lt;b</code></pre><table><tr><th><p>A</p></th></tr><tr><td><p>1</p></td></tr></table><blockquote><p>q</p></blockquote>');
  for (const part of ['## Plan', 'a **b** & [site](https://x.io)', '- x\n  - y', '- [x] done', '```\na<b\n```', '| A |\n| --- |\n| 1 |', '> q']) assert.ok(md.includes(part), part + '\n' + md);
});

test('exportAll writes sections and subpages as folders, skips the trash, keeps tags', () => {
  const db = fresh(), dir = tmp();
  const sec = Number(db.prepare("INSERT INTO sections(name) VALUES('Work')").run().lastInsertRowid);
  const a = Number(db.prepare("INSERT INTO pages(title,content,section_id,tags) VALUES('Plan: Q1?','<p>hello</p>',?,',x,y,')").run(sec).lastInsertRowid);
  db.prepare("INSERT INTO pages(title,content,parent_id) VALUES('Child','<p>kid</p>',?)").run(a);
  db.prepare("INSERT INTO pages(title,content) VALUES('Plain','<p>p</p>')").run();
  db.prepare("INSERT INTO pages(title,content,trashed) VALUES('Gone','<p>g</p>',1)").run();
  db.prepare("INSERT INTO pages(title,content,kind,day) VALUES('2026-01-02','<p>d</p>','daily','2026-01-02')").run();
  const out = path.join(dir, 'out');
  assert.equal(exportAll(db, out), 4);
  const f = path.join(out, 'Work', 'Plan Q1.md');
  assert.match(fs.readFileSync(f, 'utf8'), /^# Plan: Q1\?\n\nTags: #x #y\n\nhello/);
  assert.ok(fs.existsSync(path.join(out, 'Work', 'Plan Q1', 'Child.md')));
  assert.ok(fs.existsSync(path.join(out, 'Plain.md')) && fs.existsSync(path.join(out, 'Daily notes', '2026-01-02.md')));
  assert.ok(!fs.existsSync(path.join(out, 'Gone.md')));
});

test('export then import into a fresh database gives the same pages, tags and structure', () => {
  const db = fresh(), dir = tmp(), out = path.join(dir, 'out');
  const sec = Number(db.prepare("INSERT INTO sections(name) VALUES('Work')").run().lastInsertRowid);
  const a = Number(db.prepare("INSERT INTO pages(title,content,section_id,tags) VALUES('Plan','<h2>Goals</h2><ul><li><p>one</p></li></ul>',?,',x,')").run(sec).lastInsertRowid);
  db.prepare("INSERT INTO pages(title,content,parent_id) VALUES('Child','<p>kid</p>',?)").run(a);
  exportAll(db, out);
  const db2 = fresh();
  assert.equal(importFolder(db2, out), 2);
  const p = db2.prepare("SELECT * FROM pages WHERE title='Plan'").get(), c = db2.prepare("SELECT * FROM pages WHERE title='Child'").get();
  assert.equal(c.parent_id, p.id);
  assert.equal(db2.prepare('SELECT name FROM sections WHERE id=?').get(p.section_id).name, 'Work');
  assert.equal(p.tags, ',x,'); assert.match(p.content, /<h2>Goals<\/h2>/); assert.match(p.content, /<li>/); assert.match(p.text, /Goals one/);
});

test('import handles a Notion-style export (ids in names, html files, no heading)', () => {
  assert.equal(cleanName('Roadmap 0123456789abcdef0123456789abcdef'), 'Roadmap');
  const db = fresh(), dir = tmp();
  fs.mkdirSync(path.join(dir, 'Projects 0123456789abcdef0123456789abcdef'));
  fs.writeFileSync(path.join(dir, 'Projects 0123456789abcdef0123456789abcdef', 'Alpha 11111111111111111111111111111111.md'), 'Just text\r\n\r\n- [ ] todo');
  fs.writeFileSync(path.join(dir, 'Page.html'), '<html><head><title>From HTML</title></head><body><h1>From HTML</h1><p>Body &amp; soul</p></body></html>');
  fs.writeFileSync(path.join(dir, 'ignore.png'), 'x');
  assert.equal(importFolder(db, dir), 2);
  const alpha = db.prepare("SELECT * FROM pages WHERE title='Alpha'").get();
  assert.equal(db.prepare('SELECT name FROM sections WHERE id=?').get(alpha.section_id).name, 'Projects');
  assert.match(alpha.content, /Just text/); assert.match(alpha.content, /data-checked="false"/);
  const h = db.prepare("SELECT * FROM pages WHERE title='From HTML'").get();
  assert.match(h.text, /Body & soul/); assert.ok(!/<h1/.test(h.content));
});

test('import: an untitled exported page keeps its first line, tags keep accents, a failed import leaves nothing behind', () => {
  const db = fresh(), dir = tmp();
  fs.writeFileSync(path.join(dir, 'Untitled.md'), '# \n\nfirst line\n\nsecond');
  fs.writeFileSync(path.join(dir, 'Trip.md'), '# Trip\n\nTags: #café #Café #x\n\nbody');
  assert.equal(importFolder(db, dir), 2);
  assert.match(db.prepare("SELECT content FROM pages WHERE title='Untitled'").get().content, /first line/);
  assert.equal(db.prepare("SELECT tags FROM pages WHERE title='Trip'").get().tags, ',café,x,');
  const db2 = fresh(), bad = tmp(); fs.writeFileSync(path.join(bad, 'A.md'), 'ok'); fs.mkdirSync(path.join(bad, 'B.md')); // a folder named like a file can't be read
  db2.exec('CREATE TRIGGER boom BEFORE INSERT ON pages WHEN NEW.title = \'Boom\' BEGIN SELECT RAISE(ABORT, \'no\'); END');
  fs.writeFileSync(path.join(bad, 'Boom.md'), 'x');
  assert.throws(() => importFolder(db2, bad));
  assert.equal(db2.prepare('SELECT COUNT(*) n FROM pages').get().n, 0);
});
