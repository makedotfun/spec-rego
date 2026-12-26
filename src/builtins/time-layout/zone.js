// L091-time-layout: the zone elements of Go's time.Parse, ported from Go's src/time/format.go (parse's cases for
// stdTZ and the numeric and ISO 8601 zones). A reader takes the parse state `p`, the value at the element and the
// element, sets p.value to the value after it, and returns BAD, a range error's name, or null.

import './license.js';
import { STD } from './layout.js';
import { BAD, getnum, parseTimeZone } from './scan.js';

// The numeric zones: [length, the offset's [hour, minute, second] text spans, colon positions].
export const ZONES = new Map([
  [STD.ISO8601ColonTZ, [6, [1, 4, null], [3]]],
  [STD.numColonTZ, [6, [1, 4, null], [3]]],
  [STD.ISO8601ShortTZ, [3, [1, null, null], []]],
  [STD.numShortTZ, [3, [1, null, null], []]],
  [STD.ISO8601ColonSecondsTZ, [9, [1, 4, 7], [3, 6]]],
  [STD.numColonSecondsTZ, [9, [1, 4, 7], [3, 6]]],
  [STD.ISO8601SecondsTZ, [7, [1, 3, 5], []]],
  [STD.numSecondsTZ, [7, [1, 3, 5], []]],
  [STD.ISO8601TZ, [5, [1, 3, null], []]],
  [STD.numTZ, [5, [1, 3, null], []]],
]);
const ISO = new Set([
  STD.ISO8601TZ,
  STD.ISO8601SecondsTZ,
  STD.ISO8601ShortTZ,
  STD.ISO8601ColonTZ,
  STD.ISO8601ColonSecondsTZ,
]);

export function numZone(p, v, std) {
  if (ISO.has(std) && v[0] === 'Z') {
    p.value = v.slice(1);
    p.utc = true;
    return null;
  }
  const [len, spans, colons] = ZONES.get(std);
  if (v.length < len || colons.some((i) => v[i] !== ':')) return BAD;
  p.value = v.slice(len);
  const parts = [];
  let err = null;
  for (const at of spans) {
    const [n, , e] = err === null && at !== null ? getnum(v.slice(at, at + 2), true) : [0, '', err];
    parts.push(n);
    err = e;
  }
  const [hr, mm, ss] = parts;
  let range = null;
  if (hr > 24) range = 'time zone offset hour';
  if (mm > 60) range = 'time zone offset minute';
  if (ss > 60) range = 'time zone offset second';
  p.zoneOffset = (hr * 60 + mm) * 60 + ss;
  if (v[0] === '-') p.zoneOffset = -p.zoneOffset;
  else if (v[0] !== '+') err = BAD;
  return range ?? err;
}

export function zoneName(p, v) {
  if (v.startsWith('UTC')) {
    p.utc = true;
    p.value = v.slice(3);
    return null;
  }
  const n = parseTimeZone(v);
  if (n === 0) return BAD;
  p.zoneName = v.slice(0, n);
  p.value = v.slice(n);
  return null;
}
