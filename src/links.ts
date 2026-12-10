/** Web addresses typed or pasted as plain text (no link mark yet). */
export const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"']+/gi;
/** Cut sentence punctuation off the end of a matched address, keeping a ")" that closes a "(" inside it. */
export function trimUrl(u: string): string {
  let s = u; const count = (c: string) => s.split(c).length - 1;
  while (s.length) {
    const last = s[s.length - 1];
    if (/[.,;:!?'"\]}]/.test(last) || (last === ')' && count(')') > count('('))) s = s.slice(0, -1); else break;
  }
  return s;
}

/** Web addresses found in a piece of text: [{ from, to, url }] (offsets in the text). */
export function findUrls(text: string): { from: number; to: number; url: string }[] {
  const out: { from: number; to: number; url: string }[] = []; URL_RE.lastIndex = 0; let m: RegExpExecArray | null;
  while ((m = URL_RE.exec(text))) { const url = trimUrl(m[0]); if (url.length > 4) out.push({ from: m.index, to: m.index + url.length, url }); }
  return out;
}

/** The address to open for what the user typed: adds https:// when missing; only http(s) and mailto are allowed. Returns null if it is not an address. */
export function normalizeHref(raw: string): string | null {
  const s = raw.trim(); if (!s || /\s/.test(s)) return null;
  if (/^(https?:\/\/|mailto:)\S+/i.test(s)) return s;
  if (/^[^\s@/]+@[^\s@/]+\.[a-z]{2,}$/i.test(s)) return 'mailto:' + s;
  if (/^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+:\d+(\/|$)/i.test(s)) return null; // javascript:, file: and the like
  if (/^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+(:\d+)?([/?#]\S*)?$/i.test(s) || /^localhost(:\d+)?([/?#]\S*)?$/i.test(s)) return 'https://' + s;
  return null;
}

/** The plain-text address at a character offset inside a block of text, if any. */
export const urlAt = (text: string, offset: number) => findUrls(text).find(u => offset >= u.from && offset <= u.to)?.url ?? null;
