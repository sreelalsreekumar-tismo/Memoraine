/** Tags are stored as ",a,b," (a comma on both ends) so one tag can be found with LIKE '%,a,%'. */
export const MAX_TAGS = 12;
/** One tag as typed: lower case, no #, spaces become dashes, no commas, at most 30 characters. */
export const normTag = (s: string) => s.trim().replace(/^#+/, '').toLowerCase().replace(/[\s,]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30);
export const parseTags = (stored?: string | null): string[] => (stored ?? '').split(',').map(t => t.trim()).filter(Boolean);
export const joinTags = (tags: string[]): string => {
  const seen = new Set<string>(), out: string[] = [];
  for (const t of tags.map(normTag)) if (t && !seen.has(t) && out.length < MAX_TAGS) { seen.add(t); out.push(t); }
  return out.length ? ',' + out.join(',') + ',' : '';
};
/** SQL pattern for "has this tag" (a tag is a whole word between commas; % and _ in it are plain characters). */
export const tagLike = (tag: string) => `%,${normTag(tag).replace(/[\\%_]/g, '\\$&')},%`;
