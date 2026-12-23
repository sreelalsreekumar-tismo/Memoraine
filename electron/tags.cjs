/** Same rules as src/tags.ts (tags are stored as ",a,b,"). */
const MAX_TAGS = 12;
const normTag = s => String(s).trim().replace(/^#+/, '').toLowerCase().replace(/[\s,]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
const parseTags = stored => String(stored ?? '').split(',').map(t => t.trim()).filter(Boolean);
const joinTags = tags => { const seen = new Set(), out = []; for (const t of tags.map(normTag)) if (t && !seen.has(t) && out.length < MAX_TAGS) { seen.add(t); out.push(t); } return out.length ? ',' + out.join(',') + ',' : ''; };
const tagLike = tag => `%,${normTag(tag).replace(/[\\%_]/g, '\\$&')},%`;
module.exports = { normTag, parseTags, joinTags, tagLike, MAX_TAGS };
