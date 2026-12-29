// Runs the built interface in a plain browser (Edge, headless) the way the phone app does: no Electron, so the in-browser database takes over.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { debugPort } from './harness.mjs';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const EDGE = ['C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Google/Chrome/Application/chrome.exe'].find(existsSync);
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.wasm': 'application/wasm', '.svg': 'image/svg+xml', '.png': 'image/png' };

export const browserAvailable = !!EDGE;
export async function launchMobile({ width = 390, height = 844 } = {}) {
  const root = path.resolve(import.meta.dirname, '..', 'dist');
  const server = createServer((req, res) => {
    let f = path.join(root, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!existsSync(f) || !path.extname(f)) f = path.join(root, 'index.html');
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/`, dir = mkdtempSync(path.join(tmpdir(), 'memoraine-m-'));
  const child = spawn(EDGE, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${dir}`, '--no-first-run', '--disable-gpu', 'about:blank'], { stdio: 'ignore' });
  const port = await debugPort(dir);
  let target = null;
  for (let i = 0; i < 80 && !target; i++) { await sleep(250); try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page'); } catch { /* not up yet */ } }
  if (!target) { child.kill(); server.close(); throw new Error('the browser did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl); await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const waiting = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
  const send = (method, params = {}) => new Promise(res => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  const ev = async expr => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text); return r.result?.result?.value; };
  const until = async (expr, what = expr, ms = 8000) => { const end = Date.now() + ms; while (Date.now() < end) { if (await ev(`!!(${expr})`)) return true; await sleep(60); } throw new Error('timed out waiting for: ' + what); };
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: true });
  await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const nav = async () => { await send('Page.enable'); await send('Page.navigate', { url }); await sleep(300); await until('document.querySelector("#root") && document.querySelector("#root").children.length', 'the app to draw'); };
  await nav();
  const api = {
    ev, until, sleep, send, url, nav,
    /** Run this script in the page before the app starts, on every load (used to stand in for Android's folder picker). */
    beforeLoad: source => send('Page.addScriptToEvaluateOnNewDocument', { source }),
    q: (sel, text) => `[...document.querySelectorAll(${JSON.stringify(sel)})].find(e => ${text === undefined ? 'true' : `e.textContent.trim() === ${JSON.stringify(text)} || e.getAttribute('aria-label') === ${JSON.stringify(text)}`})`,
    click: async (sel, text) => { const q = api.q(sel, text); await until(q, `${sel} "${text ?? ''}"`); await ev(`(${q}).click()`); },
    sql: (s, p = []) => ev(`window.native.all(${JSON.stringify(s)}, ${JSON.stringify(p)})`),
    run: (s, p = []) => ev(`window.native.run(${JSON.stringify(s)}, ${JSON.stringify(p)})`),
    text: () => ev('document.body.innerText'),
    shot: async file => { const r = await send('Page.captureScreenshot', { format: 'png' }); (await import('node:fs')).writeFileSync(file, Buffer.from(r.result.data, 'base64')); },
    async close() { try { ws.close(); } catch { /* closed */ } child.kill(); server.close(); await sleep(400); try { rmSync(dir, { recursive: true, force: true }); } catch { /* locked */ } },
  };
  return api;
}
