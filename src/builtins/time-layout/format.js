// L091-time-layout: Go's Time.Format(layout) for a time in UTC, ported from Go's src/time/format.go (appendFormat,
// appendInt and appendNano). In UTC the zone's name is "UTC" and its offset 0: the ISO 8601 zones print Z and the
// numeric ones +00:00 in their shape.

import './license.js';
import { civilOf } from '../time-rfc3339.js';
import { LONG_DAYS, LONG_MONTHS, MASK, STD, digitsLen, nextStdChunk, separator } from './layout.js';

// appendInt: x in decimal, zero-padded to `width` digits, a sign before the padding.
const int = (x, width) => (x < 0 ? '-' : '') + String(Math.abs(x)).padStart(width, '0');

const hour12 = (hour) => (hour % 12 === 0 ? 12 : hour % 12);

// appendNano: a fraction of `n` digits (9 at most printed); the 9s form drops trailing zeros, and the separator
// with them, and prints nothing for no nanoseconds.
function nano(nanos, std) {
  const trim = (std & MASK) === STD.fracSecond9;
  const n = digitsLen(std);
  if (trim && (n === 0 || nanos === 0)) return '';
  let digits = int(nanos, 9);
  if (n < 9) digits = digits.slice(0, n);
  const out = separator(std) + digits;
  return trim ? out.replace(/0+$/, '').replace(/[.,]$/, '') : out;
}

const PRINTERS = new Map([
  [STD.year, (t) => int(t.year % 100, 2)],
  [STD.longYear, (t) => int(t.year, 4)],
  [STD.month, (t) => LONG_MONTHS[t.month - 1].slice(0, 3)],
  [STD.longMonth, (t) => LONG_MONTHS[t.month - 1]],
  [STD.numMonth, (t) => int(t.month, 0)],
  [STD.zeroMonth, (t) => int(t.month, 2)],
  [STD.weekDay, (t) => LONG_DAYS[t.weekday].slice(0, 3)],
  [STD.longWeekDay, (t) => LONG_DAYS[t.weekday]],
  [STD.day, (t) => int(t.day, 0)],
  [STD.underDay, (t) => (t.day < 10 ? ' ' : '') + int(t.day, 0)],
  [STD.zeroDay, (t) => int(t.day, 2)],
  [STD.underYearDay, (t) => ' '.repeat(t.yday < 10 ? 2 : Number(t.yday < 100)) + int(t.yday, 0)],
  [STD.zeroYearDay, (t) => int(t.yday, 3)],
  [STD.hour, (t) => int(t.hour, 2)],
  [STD.hour12, (t) => int(hour12(t.hour), 0)],
  [STD.zeroHour12, (t) => int(hour12(t.hour), 2)],
  [STD.minute, (t) => int(t.minute, 0)],
  [STD.zeroMinute, (t) => int(t.minute, 2)],
  [STD.second, (t) => int(t.second, 0)],
  [STD.zeroSecond, (t) => int(t.second, 2)],
  [STD.PM, (t) => (t.hour >= 12 ? 'PM' : 'AM')],
  [STD.pm, (t) => (t.hour >= 12 ? 'pm' : 'am')],
  [STD.TZ, () => 'UTC'],
  [STD.ISO8601TZ, () => 'Z'],
  [STD.ISO8601ColonTZ, () => 'Z'],
  [STD.ISO8601SecondsTZ, () => 'Z'],
  [STD.ISO8601ShortTZ, () => 'Z'],
  [STD.ISO8601ColonSecondsTZ, () => 'Z'],
  [STD.numTZ, () => '+0000'],
  [STD.numColonTZ, () => '+00:00'],
  [STD.numSecondsTZ, () => '+000000'],
  [STD.numShortTZ, () => '+00'],
  [STD.numColonSecondsTZ, () => '+00:00:00'],
  [STD.fracSecond0, (t, std) => nano(t.nanos, std)],
  [STD.fracSecond9, (t, std) => nano(t.nanos, std)],
]);

/** Go's Time.Format(layout) of the time `ns` (a bigint of nanoseconds since the epoch) in UTC. */
export function format(ns, layout) {
  const t = civilOf(ns);
  let out = '';
  let rest = layout;
  while (rest !== '') {
    const [prefix, std, suffix] = nextStdChunk(rest);
    out += prefix;
    if (std === 0) break;
    rest = suffix;
    out += PRINTERS.get(std & MASK)(t, std);
  }
  return out;
}
