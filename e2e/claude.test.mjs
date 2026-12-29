// Claude's server and the real app on the same data: what Claude writes is drawn by the app, and survives the app saving the page.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { launch } from './harness.mjs';
const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('a page made by Claude with a database, callout, page link, picture and a to-do that is a task works in the app', async () => {
  const a = await launch(), client = new Client({ name: 'test', version: '0' });
  try {
    await client.connect(new StdioClientTransport({ command: process.execPath, args: [path.resolve('electron/mcp.cjs')], env: { ...process.env, MEMORAINE_DB: path.join(a.dir, 'memoraine.db') } }));
    const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); assert.ok(!r.isError, `${name}: ${r.content[0].text}`); try { return JSON.parse(r.content[0].text); } catch { return r.content[0].text; } };
    const other = (await call('create_page', { title: 'Other page' })).id, id = (await call('create_page', { title: 'By Claude', content: 'Start here' })).id, task = (await call('add_task', { title: 'Order parts' })).id;
    assert.match(await call('get_format_guide'), /data-page-link/);
    await call('insert_blocks', { id, block: '0', where: 'after', format: 'html', content: `<div data-callout="warning"><p>Mind this</p></div><p>See <span data-page-link="${other}" data-title="Other page">Other page</span></p><ul data-type="taskList"><li data-checked="false" data-type="taskItem" data-task-id="${task}"><label><input type="checkbox"><span></span></label><div><p>Order parts</p></div></li></ul>` });
    await call('add_database', { id, columns: [{ name: 'Item' }, { name: 'Status', type: 'select', options: ['Open', 'Closed'] }, { name: 'Ok', type: 'checkbox' }], rows: [{ Item: 'Bolt <M6> "A"', Status: 'Open', Ok: true }, { Item: 'Nut', Status: 'Closed' }] });
    const pic = path.join(a.dir, 'dot.png'); fs.writeFileSync(pic, Buffer.from(PNG, 'base64')); await call('add_image', { id, path: pic, alt: 'dot', block: '0' });
    await a.ev('window.dispatchEvent(new Event("focus"))'); await a.sleep(400); await a.ev(`[...document.querySelectorAll('.list-row')].find(e => e.textContent.includes('By Claude')).click()`); await a.until(`document.querySelector('.ProseMirror .dbt')`, 'the database, drawn');
    const seen = await a.ev(`(() => { const e = document.querySelector('.ProseMirror'); return { heads: [...e.querySelectorAll('.dbt th .ell')].map(x => x.textContent), db: e.querySelector('.dbt').innerText + [...e.querySelectorAll('.dbt input, .dbt textarea')].map(x => x.value).join('|'), tags: [...e.querySelectorAll('.dbt .otag')].map(x => x.textContent), callout: e.querySelector('div[data-callout="warning"]')?.textContent, link: e.querySelector('.plink')?.textContent, img: e.querySelector('img')?.naturalWidth, todo: !!e.querySelector('li[data-task-id]') }; })()`);
    assert.deepEqual(seen.heads, ['Item', 'Status', 'Ok']); assert.ok(seen.db.includes('Bolt <M6> "A"'), seen.db); assert.deepEqual(seen.tags, ['Open', 'Closed']); assert.equal(seen.callout, 'Mind this'); assert.match(seen.link, /Other page/); assert.equal(seen.img, 1); assert.equal(seen.todo, true);
    // the to-do is ticked by Claude while the page is open: the app follows, and the task is finished
    const flat = l => l.flatMap(b => [b, ...flat(b.children ?? [])]), blocks = flat((await call('get_page_blocks', { id })).blocks), todo = blocks.find(b => b.type === 'list_item').id;
    assert.equal((await call('set_block_state', { id, block: todo, checked: true })).task_id, task); await a.ev('window.dispatchEvent(new Event("focus"))');
    await a.until(`document.querySelector('.ProseMirror li[data-task-id] input')?.checked`, 'the tick in the open page', 9000); assert.equal((await a.sql('SELECT status FROM tasks WHERE id=?', [task]))[0].status, 'done');
    // the app saves the page after typing; everything Claude made is still there and can still be read and changed
    await a.ev(`(() => { const p = document.querySelector('.ProseMirror p'); document.querySelector('.ProseMirror').focus(); const s = getSelection(); s.selectAllChildren(p); s.collapseToEnd(); document.execCommand('insertText', false, ', typed'); })()`); await a.sleep(1500);
    assert.match((await a.sql('SELECT content FROM pages WHERE id=?', [id]))[0].content, /Start here, typed/);
    const d = (await call('get_databases', { id })).databases[0]; assert.deepEqual(d.rows.map(r => r.cells), [{ Item: 'Bolt <M6> "A"', Status: 'Open', Ok: true }, { Item: 'Nut', Status: 'Closed', Ok: false }]);
    await call('update_database', { id, update_rows: [{ id: d.rows[1].id, cells: { Item: 'Washer' } }], view: 'board', group_by: 'Status' }); await a.ev('window.dispatchEvent(new Event("focus"))'); await a.until(`document.querySelectorAll('.ProseMirror .kcard').length === 2 && document.querySelector('.ProseMirror').innerText.includes('Washer')`, 'the board', 9000);
    // the reminder settings are the same ones
    await call('update_settings', { minutes_before_task: 30, morning_brief: false }); const s = await a.ev('window.native.settings.get()'); assert.deepEqual([s.taskLead, s.dailyBrief], [30, false]);
    await a.ev(`window.native.settings.set({ taskLead: 5 })`); assert.equal((await call('get_settings')).minutes_before_task, 5);
  } finally { await client.close().catch(() => {}); await a.close(); }
});
