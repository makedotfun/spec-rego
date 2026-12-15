// L094-duration: time.parse_duration_ns. Its row is in DESIGN.md "Leaves".
//
// Go's time.ParseDuration as OPA extends it: a possibly signed sequence of decimal numbers, each with an
// optional fraction and a unit suffix (ns, us, µs, μs, ms, s, m, h, and OPA's d, w and y of 24 hours,
// 7 days and 365 days), or a bare signed "0". The result is nanoseconds in an int64; a magnitude past
// that, a missing or unknown unit, or any other shape is Go's error under the builtin's name
// (eval_builtin_error, undefined in non-strict evaluation): `time: invalid duration "<s>"`,
// `time: missing unit in duration "<s>"`, or `time: unknown unit "<u>" in duration "<s>"`, with Go's
// time quote (a non-ASCII or control character as \xNN per UTF-8 byte, " and \ escaped). The integer
// part of a component is capped at the int64 maximum as Go reads it, and a fraction is scaled in
// float64 and truncated, stopping accumulating precision once it would overflow, exactly as Go does.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_duration_ns';
const MAX = 2n ** 63n - 1n;
const SECOND = 1000000000n;
const UNITS = new Map([
  ['ns', 1n],
  ['us', 1000n],
  ['µs', 1000n], // U+00B5 micro sign
  ['μs', 1000n], // U+03BC Greek mu
  ['ms', 1000000n],
  ['s', SECOND],
  ['m', 60n * SECOND],
  ['h', 3600n * SECOND],
  ['d', 86400n * SECOND],
  ['w', 604800n * SECOND],
  ['y', 31536000n * SECOND],
]);

const isDigit = (c) => c >= '0' && c <= '9';

/** Go time's quote(): printable ASCII as itself (" and \ escaped), anything else as \xNN per UTF-8 byte. */
function quoteTime(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x7f) {
      out += cp === 0x22 || cp === 0x5c ? `\\${ch}` : ch;
      continue;
    }
    const bytes =
      cp < 0x80
        ? [cp]
        : cp < 0x800
          ? [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)]
          : cp < 0x10000
            ? [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)]
            : [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
    for (const b of bytes) out += `\\x${b.toString(16).padStart(2, '0')}`;
  }
  return `${out}"`;
}

const invalid = (orig) => builtinError(NAME, `time: invalid duration ${quoteTime(orig)}`);

// Go's leadingInt: the leading digits as a uint64 capped at the int64 maximum; on no digits or overflow
// the string comes back unconsumed, which the caller reads as an invalid duration.
function leadingInt(s) {
  let x = 0n;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (x > MAX / 10n) return [0n, s];
    x = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (x > MAX) return [0n, s];
  }
  return i === 0 ? [0n, s] : [x, s.slice(i)];
}

// Go's leadingFraction: the leading digits after a point, as x and the float64 scale they were read at;
// precision stops accumulating once x would pass the int64 maximum, the rest are still consumed.
function leadingFraction(s) {
  let x = 0n;
  let scale = 1;
  let overflow = false;
  let i = 0;
  for (; i < s.length && isDigit(s[i]); i++) {
    if (overflow) continue;
    if (x > MAX / 10n) {
      overflow = true;
      continue;
    }
    const y = x * 10n + BigInt(s.charCodeAt(i) - 48);
    if (y > MAX) {
      overflow = true;
      continue;
    }
    x = y;
    scale *= 10;
  }
  return [x, scale, s.slice(i)];
}

function parseDuration(orig) {
  let s = orig;
  let neg = false;
  if (s !== '' && (s[0] === '-' || s[0] === '+')) {
    neg = s[0] === '-';
    s = s.slice(1);
  }
  if (s === '0') return 0n;
  if (s === '') throw invalid(orig);
  let d = 0n;
  while (s !== '') {
    if (s[0] !== '.' && !isDigit(s[0])) throw invalid(orig);
    const beforeInt = s.length;
    let v;
    [v, s] = leadingInt(s);
    const pre = s.length !== beforeInt;
    let f = 0n;
    let scale = 1;
    let post = false;
    if (s !== '' && s[0] === '.') {
      s = s.slice(1);
      const beforeFrac = s.length;
      [f, scale, s] = leadingFraction(s);
      post = s.length !== beforeFrac;
    }
    if (!pre && !post) throw invalid(orig);
    let i = 0;
    while (i < s.length && s[i] !== '.' && !isDigit(s[i])) i++;
    if (i === 0) throw builtinError(NAME, `time: missing unit in duration ${quoteTime(orig)}`);
    const u = s.slice(0, i);
    s = s.slice(i);
    const unit = UNITS.get(u);
    if (unit === undefined) {
      throw builtinError(NAME, `time: unknown unit ${quoteTime(u)} in duration ${quoteTime(orig)}`);
    }
    if (v > MAX / unit) throw invalid(orig);
    v *= unit;
    if (f > 0n) {
      v += BigInt(Math.trunc(Number(f) * (Number(unit) / scale)));
      if (v > MAX) throw invalid(orig);
    }
    d += v;
    if (d > MAX) throw invalid(orig);
  }
  return neg ? -d : d;
}

defineBuiltin(NAME, {
  fn: ([s]) => num(parseDuration(operandOf(NAME, 1, s, 'string'))),
});
