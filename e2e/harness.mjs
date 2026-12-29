// Starts the real app (Electron) with a throwaway data folder and drives it over the Chrome DevTools protocol.
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const electron = createRequire(import.meta.url)('electron');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/** The port the app chose for itself (it writes it in its data folder): never one that another test is using. */
export async function debugPort(dir) {
  for (let i = 0; i < 120; i++) { try { const p = Number(readFileSync(path.join(dir, 'DevToolsActivePort'), 'utf8').split('\n')[0]); if (p) return p; } catch { /* not up yet */ } await sleep(150); }
  return 0;
}

/** prepare(dir): put files in the data folder before the app starts; env: extra settings for it. */
export async function launch({ prepare, env = {} } = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'memoraine-e2e-'));
  prepare?.(dir);
  const child = spawn(electron, ['.', `--user-data-dir=${dir}`, '--remote-debugging-port=0'], { cwd: path.resolve(import.meta.dirname, '..'), stdio: 'ignore', env: { ...Object.fromEntries(Object.entries(process.env).filter(([k]) => k !== 'ELECTRON_RUN_AS_NODE')), ...env } });
  const port = await debugPort(dir); let target = null;
  for (let i = 0; i < 80 && !target; i++) {
    await sleep(250);
    try { target = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(t => t.type === 'page' && /index\.html/.test(t.url)); } catch { /* not up yet */ }
  }
  if (!target) { child.kill(); throw new Error('the app did not start'); }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const waiting = new Map();
  ws.onmessage = m => { const d = JSON.parse(m.data); if (d.id && waiting.has(d.id)) { waiting.get(d.id)(d); waiting.delete(d.id); } };
  const send = (method, params = {}) => new Promise(res => { const n = ++id; waiting.set(n, res); ws.send(JSON.stringify({ id: n, method, params })); });
  /** Run JS in the page and return its value (promises are awaited). */
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(r.result.exceptionDetails.exception?.description || r.result.exceptionDetails.text);
    return r.result?.result?.value;
  };
  const until = async (expr, what = expr, ms = 6000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await ev(`!!(${expr})`)) return true; await sleep(60); }
    throw new Error('timed out waiting for: ' + what);
  };
  await send('Emulation.setFocusEmulationEnabled', { enabled: true }); // blur/focus events fire even when the window is behind others
  await until('document.querySelector("#root") && document.querySelector("#root").children.length', 'the app to draw');
  await ev(`(() => { window.__q = (sel, text) => [...document.querySelectorAll(sel)].find(e => !text || e.textContent.trim() === text || e.getAttribute('aria-label') === text || e.title === text); })()`);
  const api = {
    ev, until, sleep, dir, send, port,
    /** Every debugging target (pages, including pop-up windows). */
    /** Run JS inside another window (a pop-up) whose address matches `pattern`. */
    evalIn: async (pattern, expr) => {
      const t = (await (await fetch(`http://127.0.0.1:${port}/json`)).json()).find(x => pattern.test(x.url)); if (!t) throw new Error('no window matches ' + pattern);
      const sock = new WebSocket(t.webSocketDebuggerUrl); await new Promise((res, rej) => { sock.onopen = res; sock.onerror = rej; });
      const out = await new Promise(res => { sock.onmessage = m => res(JSON.parse(m.data)); sock.onclose = () => res({}); setTimeout(() => res({}), 5000); /* a click can close the window before it answers */ sock.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: expr, awaitPromise: true, returnByValue: true } })); });
      sock.close(); return out.result?.result?.value;
    },
    targets: async () => (await fetch(`http://127.0.0.1:${port}/json`)).json(),
    /** Pretend the computer is in light or dark mode. */
    emulateScheme: v => send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: v }] }),
    q: (sel, text) => `window.__q(${JSON.stringify(sel)}, ${text === undefined ? 'undefined' : JSON.stringify(text)})`,
    click: async (sel, text) => { await until(api.q(sel, text), `${sel} "${text ?? ''}"`); await ev(`${api.q(sel, text)}.click()`); },
    type: async (sel, value, text) => {
      await until(api.q(sel, text), `${sel} "${text ?? ''}"`);
      await ev(`(() => { const e = ${api.q(sel, text)}; const set = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(e), 'value').set; set.call(e, ${JSON.stringify(value)}); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
    },
    key: (key, mods = {}) => ev(`window.dispatchEvent(new KeyboardEvent('keydown', { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ctrlKey: ${!!mods.ctrl}, shiftKey: ${!!mods.shift} }))`),
    sql: (s, p = []) => ev(`window.native.all(${JSON.stringify(s)}, ${JSON.stringify(p)})`),
    run: (s, p = []) => ev(`window.native.run(${JSON.stringify(s)}, ${JSON.stringify(p)})`),
    text: () => ev('document.body.innerText'),
    shot: async file => { const r = await send('Page.captureScreenshot', { format: 'png' }); (await import('node:fs')).writeFileSync(file, Buffer.from(r.result.data, 'base64')); },
    async close() { try { ws.close(); } catch { /* already closed */ } child.kill(); await sleep(400); try { rmSync(dir, { recursive: true, force: true }); } catch { /* still locked: the OS temp cleaner takes it */ } },
  };
  return api;
}
