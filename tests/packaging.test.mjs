import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the app sets the same Windows app ID as the installer, so the taskbar groups them as one icon', () => {
  const appId = JSON.parse(readFileSync('package.json', 'utf8')).build.appId;
  const main = readFileSync('electron/main.cjs', 'utf8');
  assert.ok(main.includes(`app.setAppUserModelId('${appId}')`), `main.cjs must call app.setAppUserModelId('${appId}')`);
});

test('the installer closes a running Memoraine.exe (tray copy and the Claude helper) instead of stopping', () => {
  const include = JSON.parse(readFileSync('package.json', 'utf8')).build.nsis?.include;
  assert.equal(include, 'build/installer.nsh');
  const nsh = readFileSync(include, 'utf8');
  assert.match(nsh, /!macro customInit/);
  assert.match(nsh, /taskkill \/F \/T \/IM Memoraine\.exe/);
});
