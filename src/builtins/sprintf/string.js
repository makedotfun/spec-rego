// L061-sprintf string verbs: %s, %q and the %x/%X of a string's UTF-8 bytes, in Go's fmt rules. Precision
// truncates %s and %q by runes and %x by bytes; the space flag separates %x bytes with spaces; %q quotes as
// Go's strconv.Quote, %+q keeps to ASCII, and %#q uses backquotes when the string can stand raw.

import { quote } from '../../core/text.js';
import { padString, truncateRunes } from './pad.js';
import { textValue } from './values.js';

const PRINTABLE = /^[\p{L}\p{M}\p{N}\p{P}\p{S}]$/u;
const SHORT_ESCAPES = { 7: '\\a', 8: '\\b', 9: '\\t', 10: '\\n', 11: '\\v', 12: '\\f', 13: '\\r' };

export const isPrintable = (ch) => ch === ' ' || PRINTABLE.test(ch);

const hex = (n, width) => n.toString(16).padStart(width, '0');

/** The UTF-8 bytes of `s` as an array of numbers; a lone surrogate encodes as U+FFFD, as Go ranges over it. */
export function utf8Bytes(s) {
  const bytes = [];
  for (const ch of s) {
    let cp = ch.codePointAt(0);
    if (cp >= 0xd800 && cp <= 0xdfff) cp = 0xfffd;
    if (cp < 0x80) bytes.push(cp);
    else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f));
    else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    else {
      bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f));
    }
  }
  return bytes;
}

// One rune inside a double-quoted Go string, ASCII-only when `ascii` stands (the + flag of %q).
function quotedRune(ch, ascii) {
  const cp = ch.codePointAt(0);
  if (SHORT_ESCAPES[cp] !== undefined) return SHORT_ESCAPES[cp];
  if (cp === 0x22) return '\\"';
  if (cp === 0x5c) return '\\\\';
  if (cp >= 0xd800 && cp <= 0xdfff) return '\\ufffd';
  if (isPrintable(ch) && (!ascii || cp < 0x80)) return ch;
  if (cp < 0x80) return `\\x${hex(cp, 2)}`;
  return cp > 0xffff ? `\\U${hex(cp, 8)}` : `\\u${hex(cp, 4)}`;
}

const quoteAscii = (s) => `"${[...s].map((ch) => quotedRune(ch, true)).join('')}"`;

// Go's strconv.CanBackquote: no backquote, no carriage return, nothing unprintable but a tab.
function canBackquote(s) {
  for (const ch of s) {
    if (ch === '`' || ch === '\r') return false;
    if (ch !== '\t' && !isPrintable(ch)) return false;
  }
  return true;
}

/** `s` quoted for %q under the spec's flags, precision already applied by the caller. */
export function quoteString(s, spec) {
  if (spec.flags.hash && canBackquote(s)) return `\`${s}\``;
  return spec.flags.plus ? quoteAscii(s) : quote(s);
}

/**
 * A rune quoted for %q of an integer (Go's strconv.QuoteRune, QuoteRuneToASCII under +, backquotes under #
 * when the rune can stand raw); an invalid code point quotes as U+FFFD.
 */
export function quoteRune(cp, spec) {
  if (cp < 0 || cp > 0x10ffff || (cp >= 0xd800 && cp <= 0xdfff)) return "'\ufffd'";
  const ch = String.fromCodePoint(cp);
  if (spec.flags.hash && ch !== '`' && ch !== '\r' && (ch === '\t' || isPrintable(ch))) return `\`${ch}\``;
  if (SHORT_ESCAPES[cp] !== undefined) return `'${SHORT_ESCAPES[cp]}'`;
  if (ch === "'") return "'\\''";
  if (ch === '\\') return "'\\\\'";
  if (isPrintable(ch) && (!spec.flags.plus || cp < 0x80)) return `'${ch}'`;
  if (cp < 0x80) return `'\\x${hex(cp, 2)}'`;
  return cp > 0xffff ? `'\\U${hex(cp, 8)}'` : `'\\u${hex(cp, 4)}'`;
}

/** %s of any argument: its text, truncated by runes to the precision, padded to the width. */
export function formatS(arg, spec) {
  return padString(truncateRunes(textValue(arg), spec.prec), spec);
}

/** %q of a string argument. */
export function formatQ(arg, spec) {
  return padString(quoteString(truncateRunes(arg.v, spec.prec), spec), spec);
}

/** %x or %X of a string argument: hex of its UTF-8 bytes, precision limiting the bytes taken. */
export function formatHexString(arg, spec) {
  let bytes = utf8Bytes(arg.v);
  if (spec.prec !== null) bytes = bytes.slice(0, spec.prec);
  const parts = bytes.map((b) => hex(b, 2));
  let out = spec.flags.space ? parts.join(' ') : parts.join('');
  if (spec.verb === 'X') out = out.toUpperCase();
  return padString(out, spec);
}
