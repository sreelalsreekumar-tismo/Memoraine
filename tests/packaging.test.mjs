import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

test('the app sets the same Windows app ID as the installer, so the taskbar groups them as one icon', () => {
  const appId = JSON.parse(readFileSync('package.json', 'utf8')).build.appId;
  const main = readFileSync('electron/main.cjs', 'utf8');
  assert.ok(main.includes(`app.setAppUserModelId('${appId}')`), `main.cjs must call app.setAppUserModelId('${appId}')`);
});
