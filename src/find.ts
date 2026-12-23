export type Hit = { from: number; to: number };

/** Every place `q` occurs (ignoring upper / lower case), also when the word is split by bold, links or other formatting. */
export function findHits(doc: any, q: string): Hit[] {
  const hits: Hit[] = []; const needle = q.toLowerCase(); if (!needle) return hits;
  doc.descendants((node: any, pos: number) => {
    if (!node.isTextblock) return true;
    const segs: { text: string; pos: number }[] = []; let all = '';
    node.descendants((c: any, cp: number) => { if (c.isText) { segs.push({ text: c.text, pos: pos + 1 + cp }); all += c.text; } else if (c.isLeaf) { segs.push({ text: '\n', pos: -1 }); all += '\n'; } });
    const hay = all.toLowerCase(), at = (i: number) => { let n = 0; for (const s of segs) { if (i < n + s.text.length) return s.pos + (i - n); n += s.text.length; } return -1; };
    for (let i = hay.indexOf(needle); i >= 0; i = hay.indexOf(needle, i + needle.length)) {
      const a = at(i), b = at(i + needle.length - 1);
      if (a >= 0 && b >= 0) hits.push({ from: a, to: b + 1 });
    }
    return false;
  });
  return hits;
}
