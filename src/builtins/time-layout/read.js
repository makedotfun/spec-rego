// L091-time-layout: the small readers of Go's time.Parse: its quoting, its number and name readers, its
// literal skip (runs of spaces are one), its fractional-second reader (a sign is read, as Go's atoi reads it,
// so a negative fraction is a range error) and its zone-name reader (ChST and MeST, GMT with a signed hour,
// a signed hour alone, and runs of three to five upper-case letters ending in T where Go requires it).

export const isDigit = (c) => c >= '0' && c <= '9';

/** Go time's quote(): printable ASCII as itself (" and \ escaped), anything else as \xNN per UTF-8 byte. */
export function quote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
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

/** Go's getnum: one or two digits (exactly two when fixed), as [number, rest] or null. */
export function getnum(s, fixed) {
  if (!isDigit(s[0])) return null;
  if (!isDigit(s[1])) return fixed ? null : [Number(s[0]), s.slice(1)];
  return [Number(s.slice(0, 2)), s.slice(2)];
}

/** Go's getnum3: one to three digits (exactly three when fixed), as [number, rest] or null. */
export function getnum3(s, fixed) {
  let n = 0;
  let i = 0;
  while (i < 3 && isDigit(s[i])) {
    n = n * 10 + Number(s[i]);
    i += 1;
  }
  if (i === 0 || (fixed && i !== 3)) return null;
  return [n, s.slice(i)];
}

/** Go's lookup: the index of the name `value` opens with, matching case-insensitively, as [index, rest]. */
export function lookup(names, value) {
  const lower = (c) => (c >= 'A' && c <= 'Z' ? c.toLowerCase() : c);
  for (let i = 0; i < names.length; i += 1) {
    const name = names[i];
    if (value.length < name.length) continue;
    let same = true;
    for (let j = 0; j < name.length; j += 1) {
      if (lower(value[j]) !== lower(name[j])) {
        same = false;
        break;
      }
    }
    if (same) return [i, value.slice(name.length)];
  }
  return null;
}

/** Go's atoi: an optional sign and digits only (the empty string is 0), or null. */
export function atoi(s) {
  if (!/^[+-]?[0-9]*$/.test(s) || s === '+' || s === '-') return null;
  return s === '' ? 0 : Number(s);
}

/** Go's skip: remove the literal prefix, treating runs of spaces as equivalent, as [rest, ok]. */
export function skip(value, prefix) {
  let v = value;
  let p = prefix;
  while (p.length > 0) {
    if (p[0] === ' ') {
      if (v.length > 0 && v[0] !== ' ') return [v, false];
      p = p.replace(/^ +/, '');
      v = v.replace(/^ +/, '');
      continue;
    }
    if (v.length === 0 || v[0] !== p[0]) return [v, false];
    p = p.slice(1);
    v = v.slice(1);
  }
  return [v, true];
}

/** Go's parseNanoseconds over value[0:nbytes]: [nanoseconds, rangeError, ok]. A sign is read, as Go reads it. */
export function parseNanoseconds(value, nbytes) {
  if (value[0] !== '.' && value[0] !== ',') return [0, '', false];
  const n = Math.min(nbytes, 10);
  const ns = atoi(value.slice(1, n));
  if (ns === null) return [0, '', false];
  if (ns < 0) return [0, 'fractional second', true];
  return [ns * 10 ** (10 - n), '', true];
}

/** Go's parseSignedOffset: the length of a signed hour in -23..23 (zero included), or 0. */
function signedOffsetLength(value) {
  if (value[0] !== '-' && value[0] !== '+') return 0;
  let i = 1;
  while (isDigit(value[i])) i += 1;
  if (i === 1) return 0;
  const digits = value.slice(1, i).replace(/^0+(?=[0-9])/, '');
  if (digits.length > 2 || Number(digits) > 23) return 0;
  return i;
}

/** Go's parseTimeZone: the length of the zone name `value` opens with, or 0 when it opens with none. */
export function timeZoneLength(value) {
  if (value.length < 3) return 0;
  if (value.startsWith('ChST') || value.startsWith('MeST')) return 4;
  if (value.startsWith('GMT')) return value.length === 3 ? 3 : 3 + signedOffsetLength(value.slice(3));
  if (value[0] === '+' || value[0] === '-') return signedOffsetLength(value);
  let upper = 0;
  while (upper < 6 && upper < value.length && value[upper] >= 'A' && value[upper] <= 'Z') upper += 1;
  if (upper === 3) return 3;
  if (upper === 4 && (value[3] === 'T' || value.startsWith('WITA'))) return 4;
  if (upper === 5 && value[4] === 'T') return 5;
  return 0;
}

