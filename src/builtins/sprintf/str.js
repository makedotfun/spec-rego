// L061-sprintf: string-side formatting, following Go's fmt format.go (fmtS, fmtQ, fmtSx, pad) and
// strconv quoting. A spec is {minus, plus, sharp, space, zero, wid, widP, prec, precP, sharpV, plusV}.

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };

/** Code points of `s` as an array of one-code-point strings. */
export const runes = (s) => [...s];

/** Whether Go's strconv.IsPrint holds for the code point string `ch` (ASCII space included). */
export function isPrint(ch) {
  return ch === ' ' || PRINTABLE.test(ch);
}

/** Go's pad/padString: pad to width in runes; left padding is '0' when the zero flag is set. */
export function padStr(s, spec) {
  if (!spec.widP || spec.wid === 0) return s;
  const width = spec.wid - runes(s).length;
  if (width <= 0) return s;
  if (spec.minus) return s + ' '.repeat(width);
  return (spec.zero ? '0' : ' ').repeat(width) + s;
}

/** Pad with spaces only (Go clears the zero flag first: integers, %U, Inf/NaN). */
export function padSpaces(s, spec) {
  return padStr(s, { ...spec, zero: false });
}

/** Go's truncateString: cut to prec runes when a precision is present. */
function truncate(s, spec) {
  if (!spec.precP) return s;
  const rs = runes(s);
  return rs.length <= spec.prec ? s : rs.slice(0, spec.prec).join('');
}

const hexPad = (n, w) => n.toString(16).padStart(w, '0');

/** One code point as Go's strconv.Quote writes it inside a quoted string or rune. */
function quoteRune(ch, ascii, quoteChar) {
  const cp = ch.codePointAt(0);
  if (SHORT[cp] !== undefined) return SHORT[cp];
  if (ch === quoteChar || ch === '\\') return `\\${ch}`;
  if (cp >= 0xd800 && cp <= 0xdfff) return '\\ufffd';
  if (isPrint(ch) && (!ascii || cp < 0x80)) return ch;
  if (cp < 0x80) return `\\x${hexPad(cp, 2)}`;
  return cp > 0xffff ? `\\U${hexPad(cp, 8)}` : `\\u${hexPad(cp, 4)}`;
}

/** Go's strconv.Quote, or QuoteToASCII when `ascii`. */
export function quoteGo(s, ascii) {
  let out = '"';
  for (const ch of s) out += quoteRune(ch, ascii, '"');
  return `${out}"`;
}

/** Go's strconv.QuoteRune, or QuoteRuneToASCII when `ascii`; `cp` a code point. */
export function quoteRuneGo(cp, ascii) {
  const valid = cp >= 0 && cp <= 0x10ffff && !(cp >= 0xd800 && cp <= 0xdfff);
  const ch = valid ? String.fromCodePoint(cp) : '\ufffd';
  return `'${quoteRune(ch, ascii, "'")}'`;
}

/** Go's strconv.CanBackquote. */
function canBackquote(s) {
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (ch === '`' || ch === '\r') return false;
    if (cp < 0x20 && ch !== '\t') return false;
    if (cp >= 0xd800 && cp <= 0xdfff) return false;
  }
  return true;
}

/** Go's fmtQ: truncate to precision, then backquote (#) or quote (+ for ASCII-only), then pad. */
function fmtQ(s, spec) {
  const t = truncate(s, spec);
  if (spec.sharp && canBackquote(t)) return padStr(`\`${t}\``, spec);
  return padStr(quoteGo(t, spec.plus), spec);
}

/** The UTF-8 bytes of `s`; a lone surrogate encodes as U+FFFD, as Go's range over a string yields. */
export function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
  }
  return bytes;
}

/** Go's fmtSx: hex of the string's bytes; precision counts bytes, space separates, # prefixes 0x. */
function fmtSx(s, spec, upper) {
  let bytes = utf8Bytes(s);
  if (spec.precP && spec.prec < bytes.length) bytes = bytes.slice(0, spec.prec);
  const digits = upper ? '0123456789ABCDEF' : '0123456789abcdef';
  const x = upper ? 'X' : 'x';
  const parts = bytes.map((b) => digits[b >> 4] + digits[b & 0xf]);
  let body;
  if (spec.space) body = parts.map((p) => (spec.sharp ? `0${x}${p}` : p)).join(' ');
  else body = (spec.sharp && parts.length > 0 ? `0${x}` : '') + parts.join('');
  return padStr(body, spec);
}

/**
 * A Go string argument under `verb`, or null for a bad verb. Covers fmtString's v, s, x, X and q;
 * %#v quotes (sharp itself was cleared by the caller, as Go does), %+q is ASCII-only.
 */
export function fmtString(s, verb, spec) {
  switch (verb) {
    case 'v': return spec.sharpV ? fmtQ(s, spec) : padStr(truncate(s, spec), spec);
    case 's': return padStr(truncate(s, spec), spec);
    case 'x': return fmtSx(s, spec, false);
    case 'X': return fmtSx(s, spec, true);
    case 'q': return fmtQ(s, spec);
    default: return null;
  }
}
