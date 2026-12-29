import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the app sets the same Windows app ID as the installer, so the taskbar groups them as one icon', () => {
  const appId = JSON.parse(readFileSync('package.json', 'utf8')).build.appId;
  const main = readFileSync('electron/main.cjs', 'utf8');
  assert.ok(main.includes(`app.setAppUserModelId(app.isPackaged ? '${appId}' : 'local.memoraine.dev')`), `the installed app must use '${appId}', and a development run its own name (they would share the start-with-Windows entry)`);
});

test('the installer closes a running Memoraine.exe (tray copy and the Claude helper) instead of stopping', () => {
  const include = JSON.parse(readFileSync('package.json', 'utf8')).build.nsis?.include;
  assert.equal(include, 'build/installer.nsh');
  const nsh = readFileSync(include, 'utf8');
  assert.match(nsh, /!macro customInit/);
  assert.match(nsh, /taskkill \/F \/T \/IM Memoraine\.exe/);
});

test('the README exists, shows its screenshots, and every image it links is in the repo', async () => {
  const { existsSync } = await import('node:fs');
  const readme = readFileSync('README.md', 'utf8');
  const images = [...readme.matchAll(/src="([^"]+)"/g)].map(m => m[1]);
  assert.ok(images.length >= 5, 'expected the launch screenshots');
  for (const img of images) assert.ok(existsSync(img), `README links ${img} but it does not exist`);
  for (const script of [...readme.matchAll(/npm run ([\w:-]+)/g)].map(m => m[1])) assert.ok(JSON.parse(readFileSync('package.json', 'utf8')).scripts[script], `README mentions npm run ${script}`);
});
