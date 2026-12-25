// L091-time-layout: the helpers of Go's time.Parse, ported from Go's src/time/format.go (getnum, getnum3, cutspace,
// skip, match, lookup, leadingInt, atoi, parseNanoseconds, parseSignedOffset, parseGMT, parseTimeZone and quote)
// and src/time/time.go (isLeap, daysBefore, daysIn). Go reads bytes: every string here is a UTF-8 byte string, one
// character per byte. A failure is BAD, Go's errBad.

import './license.js';

export const BAD = Symbol('errBad');

/** The UTF-8 bytes of `text`, one character per byte. */
export const bytesOf = (text) =>
  encodeURIComponent(text.toWellFormed()).replace(/%([0-9A-F]{2})/g, (_, hex) => String.fromCharCode(parseInt(hex, 16)));

// Go's time.quote over bytes.
export const quote = (bytes) =>
  `"${bytes.replace(/[\x00-\x1f\x80-\xff"\\]/g, (b) => {
    const code = b.charCodeAt(0);
    return code >= 0x20 && code < 0x80 ? `\\${b}` : `\\x${code.toString(16).padStart(2, '0')}`;
  })}"`;

export const isDigit = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';
export const commaOrPeriod = (c) => c === '.' || c === ',';

export function getnum(s, fixed) {
  if (!isDigit(s, 0)) return [0, s, BAD];
  if (!isDigit(s, 1)) return fixed ? [0, s, BAD] : [Number(s[0]), s.slice(1), null];
  return [Number(s.slice(0, 2)), s.slice(2), null];
}

export function getnum3(s, fixed) {
  let i = 0;
  while (i < 3 && isDigit(s, i)) i += 1;
  if (i === 0 || (fixed && i !== 3)) return [0, s, BAD];
  return [Number(s.slice(0, i)), s.slice(i), null];
}

const cutspace = (s) => s.replace(/^ +/, '');

// skip: the value after `prefix`, runs of spaces matching runs of spaces; on a mismatch, BAD and the value where it
// stopped.
export function skip(value, prefix) {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') return [v, BAD];
      p = cutspace(p);
      v = cutspace(v);
    } else {
      if (v.length === 0 || v[0] !== p[0]) return [v, BAD];
      p = p.slice(1);
      v = v.slice(1);
    }
  }
  return [v, null];
}

// match: equal ignoring the case of ASCII letters.
function match(s1, s2) {
  for (let i = 0; i < s1.length; i += 1) {
    const c1 = s1.charCodeAt(i) | 0x20;
    const c2 = s2.charCodeAt(i) | 0x20;
    if (s1[i] !== s2[i] && (c1 !== c2 || c1 < 0x61 || c1 > 0x7a)) return false;
  }
  return true;
}

export function lookup(tab, val) {
  for (let i = 0; i < tab.length; i += 1) {
    const v = tab[i];
    if (val.length >= v.length && match(val.slice(0, v.length), v)) return [i, val.slice(v.length), null];
  }
  return [-1, val, BAD];
}

// leadingInt: the leading digits as a bigint up to 2^63, the rest, and BAD on an overflow.
function leadingInt(s) {
  const digits = /^[0-9]*/.exec(s)[0];
  const x = BigInt(`0${digits}`);
  return x > 2n ** 63n ? [0n, s.slice(digits.length), BAD] : [x, s.slice(digits.length), null];
}

export function atoi(s) {
  let rest = s;
  const neg = rest.length > 0 && rest[0] === '-';
  if (rest.length > 0 && (rest[0] === '-' || rest[0] === '+')) rest = rest.slice(1);
  const [q, rem, err] = leadingInt(rest);
  if (err !== null || rem.length > 0) return [0, BAD];
  const x = BigInt.asIntN(64, q);
  return [Number(neg ? -x : x), null];
}

// parseNanoseconds: [nanoseconds, range error, error] of the fraction value[0:nbytes] (a separator, then digits).
export function parseNanoseconds(value, nbytes) {
  if (!commaOrPeriod(value[0])) return [0, '', BAD];
  const n = Math.min(nbytes, 10);
  const [ns, err] = atoi(value.slice(1, n));
  if (err !== null) return [0, '', err];
  if (ns < 0) return [ns, 'fractional second', null];
  return [ns * 10 ** (10 - n), '', null];
}

function parseSignedOffset(value) {
  if (value[0] !== '-' && value[0] !== '+') return 0;
  const [x, rem, err] = leadingInt(value.slice(1));
  if (err !== null || rem.length === value.length - 1 || x > 23n) return 0;
  return value.length - rem.length;
}

const parseGMT = (value) => (value.length === 3 ? 3 : 3 + parseSignedOffset(value.slice(3)));

// parseTimeZone: the length of the zone name at the head of `value`, or 0 for none.
export function parseTimeZone(value) {
  if (value.length < 3) return 0;
  if (value.startsWith('ChST') || value.startsWith('MeST')) return 4;
  if (value.startsWith('GMT')) return parseGMT(value);
  if (value[0] === '+' || value[0] === '-') return parseSignedOffset(value);
  const nUpper = /^[A-Z]{0,6}/.exec(value)[0].length;
  if (nUpper === 3) return 3;
  if (nUpper === 4 && (value[3] === 'T' || value.startsWith('WITA'))) return 4;
  if (nUpper === 5 && value[4] === 'T') return 5;
  return 0;
}

export const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
export const daysBefore = (m) => Math.trunc((214 * m - 211) / 7) + (m >= 3 ? -2 : 0);
export const daysIn = (m, year) => (m === 2 ? (isLeap(year) ? 29 : 28) : 30 + ((m + (m >> 3)) & 1));

