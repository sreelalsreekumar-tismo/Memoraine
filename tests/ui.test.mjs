import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = readFileSync('src/styles.css', 'utf8').replace(/\r\n/g, '\n'); // Git on Windows may have converted the line endings
const app = readFileSync('src/App.tsx', 'utf8');
const shortcuts = readFileSync('src/components/Shortcuts.tsx', 'utf8');

const lum = h => { const c = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255).map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
const ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + 0.05) / (y + 0.05); };
/** The colour tokens of one theme block, e.g. tokens(':root{') or tokens('[data-theme=dark]{'). */
const tokens = start => { const block = css.slice(css.indexOf(start), css.indexOf('}', css.indexOf(start))); return Object.fromEntries([...block.matchAll(/--([\w-]+):(#[0-9a-f]{6})/gi)].map(m => [m[1], m[2]])); };

for (const [name, start] of [['light', ':root{\n  --bg'], ['dark', '[data-theme=dark]{']]) {
  test(`${name} theme: small grey text is readable (4.5:1) on every surface it sits on`, () => {
    const t = tokens(start);
    for (const surface of ['bg', 'surface', 'surface-2']) assert.ok(ratio(t.muted, t[surface]) >= 4.5, `muted on ${surface} is only ${ratio(t.muted, t[surface]).toFixed(2)}:1`);
    assert.ok(ratio(t.muted, t.hover) >= 4.4, 'muted on hover');
    assert.ok(ratio(t['accent-strong'], t['accent-soft']) >= 4.5, 'active tree item text');
    assert.ok(ratio(t.fg, t.bg) >= 7, 'body text');
  });
}

test('no text smaller than 12px', () => {
  const small = [...css.matchAll(/font(?:-size)?:\s*(?:\d+\s+)?(\d+(?:\.\d+)?)px/g)].filter(m => Number(m[1]) < 12 && !/line-height/.test(m[0]));
  assert.deepEqual(small.map(m => m[0]), []);
});

test('hover-only controls also appear on keyboard focus', () => {
  assert.match(css, /\.item:focus-within \.plus/); assert.match(css, /\.task:focus-within \.x/); assert.match(css, /hover:none/);
});

test('every shortcut the list promises exists in the app, and the other way round', () => {
  const handled = { 'Ctrl K': /k === 'k'/, 'Ctrl N': /k === 'n'/, 'Ctrl D': /k === 'd'/, 'Ctrl 1': /k === '1'/, 'Ctrl 2': /k === '2'/, 'Ctrl 3': /k === '3'/, 'Ctrl ,': /k === ','/, 'Ctrl J': /k === 'j'/, 'Ctrl Shift F': /e\.shiftKey && k === 'f'/, 'Ctrl /': /k === '\/'/ };
  const listed = [...shortcuts.matchAll(/\['([^']+)',/g)].map(m => m[1]);
  for (const [k, re] of Object.entries(handled)) { assert.ok(listed.includes(k), `${k} is missing from the list`); assert.match(app, re, `${k} is listed but not handled`); }
  assert.equal(new Set(listed).size, listed.length, 'a shortcut is listed twice');
});

test('moving a page to Trash offers Undo, and the last place is remembered and checked', () => {
  const view = readFileSync('src/components/PageView.tsx', 'utf8');
  assert.match(view, /notify\('Moved to Trash', async \(\) => \{ await restorePage\(id\)/);
  assert.match(app, /localStorage\.setItem\('view'/); assert.match(app, /trashed=0', \[view\.id\]/);
});

test('Ctrl+K can run actions (> prefix) and the side bar can show labels', () => {
  const search = readFileSync('src/components/Search.tsx', 'utf8');
  assert.match(search, /startsWith\('>'\)/);
  assert.match(readFileSync('src/components/Settings.tsx', 'utf8'), /railLabels: true/);
});

test('database flags (stored as 0 or 1) are never used with && inside JSX, where a 0 would be drawn on screen', async () => {
  const { readdirSync } = await import('node:fs');
  const files = ['src/App.tsx', ...readdirSync('src/components').filter(f => f.endsWith('.tsx')).map(f => 'src/components/' + f)];
  const bad = [];
  for (const f of files) for (const [i, line] of readFileSync(f, 'utf8').split('\n').entries())
    if (/\{[\w.?]*\.(open|favorite|all_day|trashed|reminder|priority)\s&&/.test(line)) bad.push(`${f}:${i + 1}`);
  assert.deepEqual(bad, []);
});

test('the Tasks "Today" tab lists only tasks due today, finished ones too', () => {
  const tasks = readFileSync('src/components/Tasks.tsx', 'utf8');
  assert.match(tasks, /filter === 'today' \? t\.due\?\.slice\(0, 10\) === today :/);
});

test('the "Moved to Trash" toast follows the theme (surface, text, border) instead of being inverted, and its Undo is readable in both themes', () => {
  const rule = css.slice(css.indexOf('.toast{'), css.indexOf('}', css.indexOf('.toast{')));
  assert.match(rule, /background:var\(--surface\)/); assert.match(rule, /color:var\(--fg\)/); assert.match(rule, /border:1px solid var\(--line\)/);
  assert.doesNotMatch(rule, /background:var\(--fg\)/);
  const light = tokens(':root{\n  --bg'), dark = tokens('[data-theme=dark]{');
  assert.ok(ratio(light.fg, light.surface) >= 7 && ratio(dark.fg, dark.surface) >= 7, 'toast text');
  assert.ok(ratio(light['accent-strong'], light['accent-soft']) >= 4.5, 'Undo in the light theme');
  assert.ok(ratio(dark.accent, dark['accent-soft']) >= 4.5, 'Undo in the dark theme');
});

test('Tasks opens on the All tab, and adding a task jumps to the tab that shows it', () => {
  const t = readFileSync('src/components/Tasks.tsx', 'utf8');
  assert.match(t, /useState<'all' \| 'today' \| 'upcoming' \| 'done'>\('all'\)/);
  assert.match(t, /const where = !d \|\| d < today \? 'all' : d === today \? 'today' : 'upcoming';/);
});

test('spell-check is off everywhere (no red underlines in notes, titles or quick capture)', () => {
  const main = readFileSync('electron/main.cjs', 'utf8');
  assert.match(main, /preload\.cjs'\), contextIsolation: true, spellcheck: false/);
  assert.match(main, /capture-preload\.cjs'\), contextIsolation: true, spellcheck: false/);
  assert.match(readFileSync('src/components/PageView.tsx', 'utf8'), /attributes: \{ spellcheck: 'false' \}/);
});

test('Theme: Auto follows the computer (not the clock), and the dark theme is called Night everywhere', () => {
  const app = readFileSync('src/App.tsx', 'utf8'), set = readFileSync('src/components/Settings.tsx', 'utf8'), main = readFileSync('electron/main.cjs', 'utf8');
  assert.match(app, /prefs\.theme === 'auto' && systemDark/); assert.match(app, /prefers-color-scheme: dark/);
  assert.doesNotMatch(app, /hour >= 19/);
  assert.match(app, /setTheme\(prefs\.theme === 'auto' \? 'system'/);
  assert.match(main, /t === 'light' \? 'light' : 'system'/);
  assert.match(set, /\['dark', 'Night'\]/); assert.doesNotMatch(set + app + readFileSync('README.md', 'utf8'), /Evening theme|'Evening'|evening theme/);
});

test('page list: the hover buttons float over the row instead of taking room, so page names are not cut short', () => {
  assert.match(css, /\.tree \.item \.plus\{position:absolute;right:4px;top:50%/);
  assert.match(css, /\.tree \.item\{position:relative;gap:6px/);
});

test('the main window has no Windows shadow: it draws its own top bar, the same height in the window and in the page', () => {
  const main = readFileSync('electron/main.cjs', 'utf8');
  assert.match(main, /titleBarStyle: 'hidden'/); assert.match(main, /thickFrame: false/); // hasShadow:false alone does nothing on a normal Windows window
  const bar = main.match(/const BAR = (\d+)/)[1];
  assert.ok(css.includes(`.titlebar{height:${bar}px`) && css.includes(`.app{display:flex;height:calc(100vh - ${bar}px)}`));
});
