import test from 'node:test';
import assert from 'node:assert/strict';
import { Schema } from '@tiptap/pm/model';
import { findHits } from '../src/find.ts';

const schema = new Schema({
  nodes: { doc: { content: 'block+' }, paragraph: { group: 'block', content: 'inline*' }, hardBreak: { inline: true, group: 'inline' }, text: { group: 'inline' } },
  marks: { bold: {} },
});
const p = (...parts) => schema.node('paragraph', null, parts.map(x => (typeof x === 'string' ? schema.text(x) : schema.text(x.t, [schema.mark('bold')]))));
const doc = (...ps) => schema.node('doc', null, ps);
const slice = (d, h) => d.textBetween(h.from, h.to);

test('find in page: matches ignore case, come back in order and point at the right text', () => {
  const d = doc(p('Twain is a bridge. The twain meet.'), p('TWAIN again'));
  const hits = findHits(d, 'twain'); assert.equal(hits.length, 3);
  assert.deepEqual(hits.map(h => slice(d, h)), ['Twain', 'twain', 'TWAIN']);
  assert.ok(hits[0].from < hits[1].from && hits[1].from < hits[2].from);
});

test('find in page: a word split by bold or other formatting is still found, and empty or missing text finds nothing', () => {
  const d = doc(p('Hello ', { t: 'wor' }, 'ld and world'));
  const hits = findHits(d, 'world'); assert.equal(hits.length, 2); assert.equal(slice(d, hits[0]), 'wor' + 'ld');
  assert.deepEqual(findHits(d, ''), []); assert.deepEqual(findHits(d, 'zzz'), []);
});

test('find in page: matches do not run across paragraphs, and overlapping text counts once', () => {
  const d = doc(p('abc'), p('def'));
  assert.deepEqual(findHits(d, 'cd'), []);
  assert.equal(findHits(doc(p('aaaa')), 'aa').length, 2);
});
