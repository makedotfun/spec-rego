// The small readers Go's time.Parse is built from (time/format.go): atoi, getnum, getnum3, lookup, skip,
// parseTimeZone and the shapes of the numeric zone chunks. Every one works on the value's text from its start and
// hands back what is left.

import { STD } from './layout.js';

export const isDigit = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';
export const commaOrPeriod = (c) => c === '.' || c === ',';
const cutspace = (s) => s.replace(/^ +/, '');

/** Go's atoi: an optional sign then digits (none is zero); null when anything else or too long. */
export function atoi(s) {
  const m = /^([+-]?)([0-9]*)$/.exec(s);
  if (m === null || m[2].length > 18) return null;
  const n = Number(m[2] === '' ? '0' : m[2]);
  return m[1] === '-' ? -n : n;
}

/** One or two digits ([n, rest]), exactly two when `fixed`; null when there is none. */
export function getnum(s, fixed) {
  if (!isDigit(s, 0)) return null;
  if (!isDigit(s, 1)) return fixed ? null : [s.charCodeAt(0) - 48, s.slice(1)];
  return [(s.charCodeAt(0) - 48) * 10 + s.charCodeAt(1) - 48, s.slice(2)];
}

/** One to three digits ([n, rest]), exactly three when `fixed`. */
export function getnum3(s, fixed) {
  let n = 0;
  let i = 0;
  for (; i < 3 && isDigit(s, i); i += 1) n = n * 10 + s.charCodeAt(i) - 48;
  if (i === 0 || (fixed && i !== 3)) return null;
  return [n, s.slice(i)];
}

// asciiFold: the ASCII letters of `s` lower-cased, nothing else touched.
const asciiFold = (s) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());

/** The first table entry `val` starts with, letter case ignored: [index, rest] or null. */
export function lookup(table, val) {
  for (let i = 0; i < table.length; i += 1) {
    const v = table[i];
    if (val.length >= v.length && asciiFold(val.slice(0, v.length)) === asciiFold(v)) return [i, val.slice(v.length)];
  }
  return null;
}

/** `value` past the literal `prefix` ([rest, ok]); a space in the prefix eats any run of spaces in both. */
export function skip(value, prefix) {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') return [v, false];
      p = cutspace(p);
      v = cutspace(v);
      continue;
    }
    if (v.length === 0 || v[0] !== p[0]) return [v, false];
    p = p.slice(1);
    v = v.slice(1);
  }
  return [v, true];
}

// parseSignedOffset: the length of a `+hh`/`-h` offset at the start of `value` (0 when there is none).
function parseSignedOffset(value) {
  const m = /^[+-]([0-9]+)/.exec(value);
  if (m === null || m[1].length > 18 || Number(m[1]) > 23) return 0;
  return m[0].length;
}

/** The length of the zone abbreviation at the start of `value`, 0 when it is not one. */
export function parseTimeZone(value) {
  if (value.length < 3) return 0;
  if (value.startsWith('ChST') || value.startsWith('MeST')) return 4;
  if (value.startsWith('GMT')) return value.length === 3 ? 3 : 3 + parseSignedOffset(value.slice(3));
  if (value[0] === '+' || value[0] === '-') return parseSignedOffset(value);
  let n = 0;
  while (n < 6 && n < value.length && value[n] >= 'A' && value[n] <= 'Z') n += 1;
  if (n === 3) return 3;
  if (n === 4 && (value[3] === 'T' || value.startsWith('WITA'))) return 4;
  if (n === 5 && value[4] === 'T') return 5;
  return 0;
}

/** The shapes of the numeric zone chunks: the value's length and where its hours, minutes and seconds sit. */
export const ZONE_SHAPE = {
  [STD.ISO8601_COLON_TZ]: { len: 6, colons: [3], h: 1, m: 4, s: -1 },
  [STD.NUM_COLON_TZ]: { len: 6, colons: [3], h: 1, m: 4, s: -1 },
  [STD.NUM_SHORT_TZ]: { len: 3, colons: [], h: 1, m: -1, s: -1 },
  [STD.ISO8601_SHORT_TZ]: { len: 3, colons: [], h: 1, m: -1, s: -1 },
  [STD.ISO8601_COLON_SECONDS_TZ]: { len: 9, colons: [3, 6], h: 1, m: 4, s: 7 },
  [STD.NUM_COLON_SECONDS_TZ]: { len: 9, colons: [3, 6], h: 1, m: 4, s: 7 },
  [STD.ISO8601_SECONDS_TZ]: { len: 7, colons: [], h: 1, m: 3, s: 5 },
  [STD.NUM_SECONDS_TZ]: { len: 7, colons: [], h: 1, m: 3, s: 5 },
  [STD.ISO8601_TZ]: { len: 5, colons: [], h: 1, m: 3, s: -1 },
  [STD.NUM_TZ]: { len: 5, colons: [], h: 1, m: 3, s: -1 },
};

/** The ISO zone chunks a lone `Z` satisfies. */
export const Z_OK = new Set([STD.ISO8601_TZ, STD.ISO8601_SHORT_TZ, STD.ISO8601_COLON_TZ]);
