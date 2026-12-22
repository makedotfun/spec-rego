// Go's regexp/syntax escapes and character classes (parse.go: parseEscape, parseClass, parseUnicodeClass,
// parsePerlClassEscape, parseNamedClass), over a parser state {s, i, flags}. Every error is Go's, with its code and
// the expression it quotes.

import { foldOrbit } from './fold.js';
import { perlGroup, posixGroup, unicodeTest } from './tables.js';

/** A pattern Go's parser rejects: the message is Go's `error parsing regexp: <code>: `<expr>``. */
export class RegexSyntaxError extends Error {
  constructor(code, expr) {
    super(`error parsing regexp: ${code}: \`${expr}\``);
    this.code = code;
    this.expr = expr;
  }
}

export const syntaxError = (code, expr) => new RegexSyntaxError(code, expr);

const INVALID_ESCAPE = 'invalid escape sequence';
const INVALID_RANGE = 'invalid character class range';
const RUNE_ERROR = 0xfffd;

const isAlnum = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);
const isOctal = (ch) => ch !== undefined && ch >= '0' && ch <= '7';

function unhex(cp) {
  if (cp >= 0x30 && cp <= 0x39) return cp - 0x30;
  if (cp >= 0x61 && cp <= 0x66) return cp - 0x61 + 10;
  if (cp >= 0x41 && cp <= 0x46) return cp - 0x41 + 10;
  return -1;
}

/** The code point at p.i, advancing past it; Go's RuneError without advancing at the end. */
export function nextRune(p) {
  if (p.i >= p.s.length) return RUNE_ERROR;
  const cp = p.s.codePointAt(p.i);
  p.i += cp > 0xffff ? 2 : 1;
  return cp;
}

const C_ESCAPES = new Map([['a', 7], ['f', 12], ['n', 10], ['r', 13], ['t', 9], ['v', 11]]);

// hexEscape: after `\x`: two hex digits, or any number of them in braces; -1 when malformed.
function hexEscape(p) {
  if (p.i >= p.s.length) return -1;
  const c = nextRune(p);
  if (c !== 0x7b) {
    const x = unhex(c);
    const y = unhex(nextRune(p));
    return x < 0 || y < 0 ? -1 : x * 16 + y;
  }
  let r = 0;
  let nhex = 0;
  for (;;) {
    if (p.i >= p.s.length) return -1;
    const d = nextRune(p);
    if (d === 0x7d) break;
    const v = unhex(d);
    if (v < 0) return -1;
    r = r * 16 + v;
    if (r > 0x10ffff) return -1;
    nhex += 1;
  }
  return nhex === 0 ? -1 : r;
}

/** parseEscape: at a backslash; the code point it stands for, p.i moved past it. */
export function parseEscape(p) {
  const { s } = p;
  const start = p.i;
  if (start + 1 >= s.length) throw syntaxError('trailing backslash at end of expression', '');
  p.i += 1;
  const c = nextRune(p);
  if (c < 0x80 && !isAlnum(c)) return c;
  const ch = String.fromCodePoint(c);
  if (ch === '0' || (ch >= '1' && ch <= '7' && isOctal(s[p.i]))) {
    let r = c - 0x30;
    for (let k = 0; k < 2 && isOctal(s[p.i]); k += 1) {
      r = r * 8 + (s.charCodeAt(p.i) - 0x30);
      p.i += 1;
    }
    return r;
  }
  if (ch === 'x') {
    const r = hexEscape(p);
    if (r >= 0) return r;
  } else if (C_ESCAPES.has(ch)) {
    return C_ESCAPES.get(ch);
  }
  throw syntaxError(INVALID_ESCAPE, s.slice(start, p.i));
}

/** parseUnicodeClass: at `\p` or `\P`; the group {test, neg} of `\pL`, `\p{Greek}` or `\P{^Lu}`. */
export function parseUnicodeClass(p) {
  const { s } = p;
  const start = p.i;
  let neg = s[start + 1] === 'P';
  p.i += 2;
  let seq;
  let name;
  const c = nextRune(p);
  if (c !== 0x7b) {
    seq = s.slice(start, p.i);
    name = seq.slice(2);
  } else {
    const end = s.indexOf('}', start);
    if (end < 0) throw syntaxError(INVALID_RANGE, s.slice(start));
    seq = s.slice(start, end + 1);
    name = s.slice(start + 3, end);
    p.i = end + 1;
  }
  if (name.startsWith('^')) {
    neg = !neg;
    name = name.slice(1);
  }
  const test = unicodeTest(name);
  if (test === null) throw syntaxError(INVALID_RANGE, seq);
  return { test, neg };
}

/** parsePerlClassEscape: the group of `\d`, `\s`, `\w` or their capitals at p.i, or null. */
export function parsePerlClassEscape(p) {
  if (p.s[p.i] !== '\\' || p.i + 1 >= p.s.length) return null;
  const group = perlGroup(p.s.slice(p.i, p.i + 2));
  if (group !== null) p.i += 2;
  return group;
}

// parseNamedClass: the POSIX group `[:name:]` at p.i, or null when there is no `:]` to close one.
function parseNamedClass(p) {
  const { s } = p;
  const end = s.indexOf(':]', p.i + 2);
  if (end < 0) return null;
  const name = s.slice(p.i, end + 2);
  const group = posixGroup(name);
  if (group === null) throw syntaxError(INVALID_RANGE, name);
  p.i = end + 2;
  return group;
}

// parseClassChar: one character of a class, escaped or not; the class is unclosed at the end of the pattern.
function parseClassChar(p, start) {
  if (p.i >= p.s.length) throw syntaxError('missing closing ]', p.s.slice(start));
  return p.s[p.i] === '\\' ? parseEscape(p) : nextRune(p);
}

// classItem: the next range or group of a class body, as {test, neg}.
function classItem(p, start) {
  const { s } = p;
  if (s.startsWith('[:', p.i)) {
    const group = parseNamedClass(p);
    if (group !== null) return group;
  }
  if (s.startsWith('\\p', p.i) || s.startsWith('\\P', p.i)) return parseUnicodeClass(p);
  const perl = parsePerlClassEscape(p);
  if (perl !== null) return perl;
  const from = p.i;
  const lo = parseClassChar(p, start);
  let hi = lo;
  if (s[p.i] === '-' && p.i + 1 < s.length && s[p.i + 1] !== ']') {
    p.i += 1;
    hi = parseClassChar(p, start);
    if (hi < lo) throw syntaxError(INVALID_RANGE, s.slice(from, p.i));
  }
  return { test: (cp) => cp >= lo && cp <= hi, neg: false };
}

/**
 * parseClass: at `[`; the class node {op: 'class', test} of `[a-z]`, `[^\d.]`, `[[:alpha:]]`. A `]` or `-` first is
 * literal, and `-` is literal anywhere else it is not a range. Under (?i) a character is in the class when any of
 * its fold orbit is; a group's complement is taken after that, as Go negates the folded class.
 */
export function parseClass(p) {
  const start = p.i;
  p.i += 1;
  let negate = false;
  if (p.s[p.i] === '^') {
    negate = true;
    p.i += 1;
  }
  const items = [];
  let first = true;
  while (p.i >= p.s.length || p.s[p.i] !== ']' || first) {
    first = false;
    items.push(classItem(p, start));
  }
  p.i += 1;
  const { fold } = p.flags;
  const has = (cp) => items.some(({ test, neg }) => (fold ? foldOrbit(cp).some(test) : test(cp)) !== neg);
  return { op: 'class', test: negate ? (cp) => !has(cp) : has };
}
