// L073-re2: a single-character escape of a pattern (Go's parseEscape): octal `\0` `\12` `\123`, hexadecimal `\x41`
// and `\x{10FFFF}`, the C escapes `\a \f \n \r \t \v`, and any ASCII character that is no letter or digit as itself.
// A single digit 1-9 is a back-reference, which RE2 has not; every other letter is refused.
//
// Follows Go's regexp/syntax (parse.go): Copyright 2011 The Go Authors. All rights reserved. Use of this source code
// is governed by a BSD-style license, reproduced at the end of error.js.

import { ERR, fail, widthOf } from './error.js';
import { MAX_RUNE } from './unicode.js';

const C_ESCAPES = new Map([['a', 7], ['f', 12], ['n', 10], ['r', 13], ['t', 9], ['v', 11]]);
const HEX_DIGITS = '0123456789abcdef';

const isOctal = (ch) => ch !== undefined && ch >= '0' && ch <= '7';
const isAlnum = (cp) => (cp >= 0x30 && cp <= 0x39) || (cp >= 0x41 && cp <= 0x5a) || (cp >= 0x61 && cp <= 0x7a);

/** The value of a hexadecimal digit given as a code point, or -1. */
function unhex(cp) {
  if (cp < 0 || cp > 0x7f) return -1;
  return HEX_DIGITS.indexOf(String.fromCharCode(cp).toLowerCase());
}

/** Up to three octal digits, the first already read as `digit`. */
function octal(s, digit, at) {
  let rune = digit;
  let t = at;
  for (let i = 1; i < 3 && isOctal(s[t]); i += 1) {
    rune = rune * 8 + Number(s[t]);
    t += 1;
  }
  return { rune, next: t };
}

/** `\x{...}` from behind its brace: hexadecimal digits only, at least one, no more than the largest code point. */
function bracedHex(s, start, at) {
  let t = at;
  let rune = 0;
  let digits = 0;
  for (;;) {
    if (t >= s.length) fail(ERR.escape, s.slice(start, t));
    const cp = s.codePointAt(t);
    t += widthOf(cp);
    if (cp === 0x7d) break;
    const v = unhex(cp);
    if (v < 0) fail(ERR.escape, s.slice(start, t));
    rune = rune * 16 + v;
    if (rune > MAX_RUNE) fail(ERR.escape, s.slice(start, t));
    digits += 1;
  }
  if (digits === 0) fail(ERR.escape, s.slice(start, t));
  return { rune, next: t };
}

/** `\x` from behind the x: two hexadecimal digits, or any number of them in braces. */
function hex(s, start, at) {
  if (at >= s.length) fail(ERR.escape, s.slice(start, at));
  const first = s.codePointAt(at);
  let t = at + widthOf(first);
  if (first === 0x7b) return bracedHex(s, start, t);
  let second = -1;
  if (t < s.length) {
    second = s.codePointAt(t);
    t += widthOf(second);
  }
  const [x, y] = [unhex(first), unhex(second)];
  if (x < 0 || y < 0) fail(ERR.escape, s.slice(start, t));
  return { rune: x * 16 + y, next: t };
}

/** The escape at `start` (a backslash) of the pattern `s`: {rune, next}, or Go's parse error. */
export function parseEscape(s, start) {
  let t = start + 1;
  if (t >= s.length) fail(ERR.trailingBackslash, '');
  const cp = s.codePointAt(t);
  t += widthOf(cp);
  const ch = String.fromCodePoint(cp);
  if (ch === '0' || (ch >= '1' && ch <= '7' && isOctal(s[t]))) return octal(s, cp - 0x30, t);
  if (ch === 'x') return hex(s, start, t);
  if (C_ESCAPES.has(ch)) return { rune: C_ESCAPES.get(ch), next: t };
  if (cp < 0x80 && !isAlnum(cp)) return { rune: cp, next: t };
  return fail(ERR.escape, s.slice(start, t));
}
