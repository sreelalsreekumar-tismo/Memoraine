import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import { zipStore, unzip, crc32 } from '../src/mobile/zip.ts';

test('crc32 matches the standard check value', () => assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926));
test('zipStore then unzip returns the same files (folders, accents, empty file)', async () => {
  const files = [{ rel: 'Work/Plan.md', text: '# Plan\n\nhéllo ✓' }, { rel: 'Daily notes/2026-01-02.md', text: 'x' }, { rel: 'Empty.md', text: '' }];
  const back = await unzip(zipStore(files));
  assert.deepEqual(back, files);
});
test('unzip reads a deflated zip made by other tools, and rejects junk', async () => {
  // build a one-file deflated zip by hand
  const data = new TextEncoder().encode('# Hello\n\nworld world world world'), comp = deflateRawSync(data), name = new TextEncoder().encode('a.md');
  const { crc32: c } = await import('../src/mobile/zip.ts'); const crc = c(data);
  const lh = Buffer.alloc(30 + name.length); lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x800, 6); lh.writeUInt16LE(8, 8); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(comp.length, 18); lh.writeUInt32LE(data.length, 22); lh.writeUInt16LE(name.length, 26); name.forEach((b, i) => lh[30 + i] = b);
  const ch = Buffer.alloc(46 + name.length); ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x800, 8); ch.writeUInt16LE(8, 10); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(comp.length, 20); ch.writeUInt32LE(data.length, 24); ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE(0, 42); name.forEach((b, i) => ch[46 + i] = b);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(ch.length, 12); end.writeUInt32LE(lh.length + comp.length, 16);
  const zip = new Uint8Array(Buffer.concat([lh, comp, ch, end]));
  assert.deepEqual(await unzip(zip), [{ rel: 'a.md', text: '# Hello\n\nworld world world world' }]);
  await assert.rejects(unzip(new Uint8Array(40)), /not a zip/);
});
