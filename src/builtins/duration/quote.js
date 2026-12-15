// L094-duration: the two quotings duration errors carry. Go's time.ParseDuration builds its messages with the time
// package's own quote (src/time/format.go): printable ASCII as itself, `"` and `\` backslashed, and every byte of a
// control character (below 0x20) or a non-ASCII rune as `\xNN` (`µ` is `\xc2\xb5`, a tab `\x09`). OPA's
// parseExtendedDuration rewrites a refusal with fmt's `%q`, strconv.Quote: printable Unicode kept, `\n`/`\t`/...
// named, other non-printable runes as `\xNN`, `\uNNNN`, `\UNNNNNNNN`.

const hex = (n, width = 2) => n.toString(16).padStart(width, '0');

/** The UTF-8 bytes of a code point. */
function utf8(cp) {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

/** The time package's quote: bytes of control and non-ASCII characters as \xNN. */
export function quoteTime(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    const fixed = cp >= 0xd800 && cp <= 0xdfff ? 0xfffd : cp;
    if (fixed >= 0x20 && fixed < 0x80) out += fixed === 0x22 || fixed === 0x5c ? `\\${ch}` : ch;
    else out += utf8(fixed).map((b) => `\\x${hex(b)}`).join('');
  }
  return `${out}"`;
}

const NAMED = new Map([[7, '\\a'], [8, '\\b'], [12, '\\f'], [10, '\\n'], [13, '\\r'], [9, '\\t'], [11, '\\v']]);

function isPrint(cp) {
  if (cp >= 0x20 && cp <= 0x7e) return true;
  if (cp <= 0xff) return cp >= 0xa1 && cp !== 0xad;
  return /[\p{L}\p{M}\p{N}\p{S}\p{P}]/u.test(String.fromCodePoint(cp));
}

/** strconv.Quote, as fmt's %q writes a string. */
export function quoteStrconv(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp === 0x22 || cp === 0x5c) out += `\\${ch}`;
    else if (isPrint(cp)) out += ch;
    else if (NAMED.has(cp)) out += NAMED.get(cp);
    else if (cp < 0x20 || cp === 0x7f) out += `\\x${hex(cp)}`;
    else if (cp >= 0xd800 && cp <= 0xdfff) out += '\\ufffd';
    else if (cp < 0x10000) out += `\\u${hex(cp, 4)}`;
    else out += `\\U${hex(cp, 8)}`;
  }
  return `${out}"`;
}
