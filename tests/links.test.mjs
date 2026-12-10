// Links: plain web addresses, the address checker for the Add link box, and the editor wiring.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findUrls, normalizeHref, trimUrl, urlAt } from '../src/links.ts';

test('plain addresses are found in text, without the sentence punctuation after them', () => {
  const t = 'See https://twain.org/spec/, and (https://example.com/a_(b)) or www.naps2.com/doc.';
  assert.deepEqual(findUrls(t).map(u => u.url), ['https://twain.org/spec/', 'https://example.com/a_(b)', 'www.naps2.com/doc']);
  assert.deepEqual(findUrls('no links here, just words.'), []);
  assert.equal(trimUrl('https://a.com/x?y=1!'), 'https://a.com/x?y=1');
});

test('urlAt: finds the address under a character position (for Ctrl+click on plain text)', () => {
  const t = 'TWAIN specification: https://twain.org/specification/ done';
  const at = t.indexOf('twain.org') + 3;
  assert.equal(urlAt(t, at), 'https://twain.org/specification/');
  assert.equal(urlAt(t, 2), null);
  assert.equal(urlAt(t, t.length - 1), null);
});

test('Add link box: what counts as an address (https:// is added, mail works, scripts and nonsense are refused)', () => {
  assert.equal(normalizeHref('https://example.com/a?b=1'), 'https://example.com/a?b=1');
  assert.equal(normalizeHref('  example.com  '), 'https://example.com');
  assert.equal(normalizeHref('www.example.com/path'), 'https://www.example.com/path');
  assert.equal(normalizeHref('localhost:3000/x'), 'https://localhost:3000/x');
  assert.equal(normalizeHref('me@example.com'), 'mailto:me@example.com');
  assert.equal(normalizeHref('mailto:me@example.com'), 'mailto:me@example.com');
  for (const bad of ['', '   ', 'javascript:alert(1)', 'file:///c:/x', 'two words.com', 'justaword', 'data:text/html,x']) assert.equal(normalizeHref(bad), null, bad);
});

test('editor wiring: Ctrl+click opens links, Ctrl+L and "/Link" add one, plain addresses look like links, only web addresses leave the app', () => {
  const view = readFileSync('src/components/PageView.tsx', 'utf8'), main = readFileSync('electron/main.cjs', 'utf8'), css = readFileSync('src/styles.css', 'utf8');
  assert.match(view, /openOnClick: false/); assert.match(view, /autolink: true/); assert.match(view, /linkOnPaste: true/);
  assert.match(view, /handleClick: [^\n]*\n[^\n]*ctrlKey \|\| e\.metaKey/); assert.match(view, /label: 'Link'/); assert.match(view, /key\.toLowerCase\(\) === 'l'/);
  assert.match(view, /'\[\$2\]\(\$1\)'/); // Markdown export keeps links
  assert.match(css, /\.plain-url/); assert.match(css, /body\.mod-down/);
  assert.match(main, /\^\(https\?:\|mailto:\)/);
  assert.ok(readFileSync('src/components/Shortcuts.tsx', 'utf8').includes('Ctrl'));
});
