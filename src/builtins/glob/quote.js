// L079-glob: glob.quote_meta (gobwas/glob v1.1.0's QuoteMeta): a backslash before every glob
// meta character, so the result is a pattern matching the text literally. Characters special
// only in one context (`,` in `{...}`, `-` and `!` in `[...]`) are left alone, as gobwas leaves
// them; `.` was never special.

// quoteMeta(text): the text with each of `* ? [ ] { } \` escaped by a backslash.
const META = new Set(['*', '?', '[', ']', '{', '}', '\\']);

export function quoteMeta(text) {
  let out = '';
  for (const ch of text) {
    if (META.has(ch)) out += '\\';
    out += ch;
  }
  return out;
}

// Round trip: glob.match(quote_meta(s), null, s) is true, and it is false for any text that
// is not s, since every character the pattern could read as a wildcard is escaped.
