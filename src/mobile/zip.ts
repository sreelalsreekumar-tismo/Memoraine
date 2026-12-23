// A small ZIP writer and reader (so the phone can hand over / take in a folder of Markdown files as one file). No imports.
export type Entry = { rel: string; text: string };
const enc = new TextEncoder(), dec = new TextDecoder();
const TABLE = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
export function crc32(b: Uint8Array) { let c = 0xffffffff; for (let i = 0; i < b.length; i++) c = TABLE[(c ^ b[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

/** Make a zip (files stored, not compressed: Markdown is small and every unzip tool reads it). */
export function zipStore(entries: Entry[]): Uint8Array {
  const parts: Uint8Array[] = [], central: Uint8Array[] = []; let offset = 0;
  const u16 = (v: DataView, o: number, n: number) => v.setUint16(o, n, true), u32 = (v: DataView, o: number, n: number) => v.setUint32(o, n >>> 0, true);
  for (const e of entries) {
    const name = enc.encode(e.rel), data = enc.encode(e.text), crc = crc32(data);
    const lh = new Uint8Array(30 + name.length), lv = new DataView(lh.buffer);
    u32(lv, 0, 0x04034b50); u16(lv, 4, 20); u16(lv, 6, 0x0800); u16(lv, 8, 0); u16(lv, 10, 0); u16(lv, 12, 0x21); u32(lv, 14, crc); u32(lv, 18, data.length); u32(lv, 22, data.length); u16(lv, 26, name.length); u16(lv, 28, 0); lh.set(name, 30);
    const ch = new Uint8Array(46 + name.length), cv = new DataView(ch.buffer);
    u32(cv, 0, 0x02014b50); u16(cv, 4, 20); u16(cv, 6, 20); u16(cv, 8, 0x0800); u16(cv, 10, 0); u16(cv, 12, 0); u16(cv, 14, 0x21); u32(cv, 16, crc); u32(cv, 20, data.length); u32(cv, 24, data.length); u16(cv, 28, name.length); u32(cv, 42, offset); ch.set(name, 46);
    parts.push(lh, data); central.push(ch); offset += lh.length + data.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0), end = new Uint8Array(22), ev = new DataView(end.buffer);
  u32(ev, 0, 0x06054b50); u16(ev, 8, entries.length); u16(ev, 10, entries.length); u32(ev, 12, cdSize); u32(ev, 16, offset);
  const all = [...parts, ...central, end], out = new Uint8Array(all.reduce((n, p) => n + p.length, 0)); let o = 0; for (const p of all) { out.set(p, o); o += p.length; }
  return out;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const ds = new DecompressionStream('deflate-raw'), w = ds.writable.getWriter(); w.write(data as BufferSource); w.close();
  return new Uint8Array(await new Response(ds.readable).arrayBuffer());
}
/** Read the files of a zip (stored or deflated), as text. Folders are skipped. */
export async function unzip(bytes: Uint8Array): Promise<Entry[]> {
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let eocd = -1; for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 65557); i--) if (v.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('This is not a zip file');
  const count = v.getUint16(eocd + 10, true); let p = v.getUint32(eocd + 16, true); const out: Entry[] = [];
  for (let n = 0; n < count; n++) {
    if (v.getUint32(p, true) !== 0x02014b50) throw new Error('The zip file is damaged');
    const flags = v.getUint16(p + 8, true), method = v.getUint16(p + 10, true), csize = v.getUint32(p + 20, true), nlen = v.getUint16(p + 28, true), xlen = v.getUint16(p + 30, true), clen = v.getUint16(p + 32, true), lho = v.getUint32(p + 42, true);
    const name = (flags & 0x800 ? dec : new TextDecoder('latin1')).decode(bytes.subarray(p + 46, p + 46 + nlen)); p += 46 + nlen + xlen + clen;
    if (name.endsWith('/') || name.startsWith('__MACOSX/')) continue;
    const ls = lho + 30 + v.getUint16(lho + 26, true) + v.getUint16(lho + 28, true), raw = bytes.subarray(ls, ls + csize);
    if (method !== 0 && method !== 8) throw new Error('This zip uses a compression method Memoraine cannot read');
    out.push({ rel: name.replace(/\\/g, '/'), text: dec.decode(method === 0 ? raw : await inflateRaw(raw)) });
  }
  return out;
}
