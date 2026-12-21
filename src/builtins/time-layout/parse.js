// L091-time-layout: Go's time.Parse in UTC. The layout's elements are read from the text one after another, the
// text between them having to stand in the text too; a later element of a kind overrides an earlier one. What is
// read is then made a time: an hour of the afternoon, a day of the year turned into month and day, the day checked
// against its month, and a numeric offset taken off unless the text names UTC.

import { firstElement } from './chunks.js';
import { DAYS, MONTHS, dayCount, leap, monthLength } from './civil.js';
import { BAD, Fault, afterPrefix, fractionOf, isDigit, isMark, nameAt, quoted, threeDigits, twoDigits, wholeOf } from './read.js';
import { readOffset, readZone } from './zone.js';

const SHORT_MONTHS = MONTHS.map((name) => name.slice(0, 3));
const SHORT_DAYS = DAYS.map((name) => name.slice(0, 3));
const SECOND = 10n ** 9n;

// Keeps the number of `pair` as `field` when it is within its range, and answers the rest.
function keep(t, field, pair, low, high) {
  if (pair === BAD) return BAD;
  if (pair[0] < low || pair[0] > high) throw new Fault(`: ${field === 'hour12' ? 'hour' : field} out of range`);
  t[field === 'hour12' ? 'hour' : field] = pair[0];
  return pair[1];
}

const named = (t, field, pair) => (pair === BAD ? BAD : keep(t, field, [pair[0] + 1, pair[1]], 1, 12));
const skipped = (pair) => (pair === BAD ? BAD : pair[1]);
const unpadded = (s, most) => s.slice(/^ */.exec(s.slice(0, most))[0].length);

// A fraction written after the seconds where the layout's next element is no fraction.
function looseFraction(t, s, after) {
  if (s === BAD || !isMark(s[0]) || !isDigit(s, 1)) return s;
  const next = firstElement(after).element;
  if (next !== undefined && next.digits !== undefined) return s;
  const size = /^.[0-9]+/.exec(s)[0].length;
  t.nanos = fractionOf(s, size);
  return s.slice(size);
}

function half(t, s, am, pm) {
  const word = s.slice(0, 2);
  if (word !== am && word !== pm) return BAD;
  t.half = word === pm ? 'pm' : 'am';
  return s.slice(2);
}

const READERS = {
  year(t, s) {
    const n = s.length < 2 ? BAD : wholeOf(s.slice(0, 2));
    if (n === BAD) return BAD;
    t.year = n + (n >= 69 ? 1900 : 2000);
    return s.slice(2);
  },
  longYear(t, s) {
    if (!/^[0-9]{4}/.test(s)) return BAD;
    t.year = Number(s.slice(0, 4));
    return s.slice(4);
  },
  month: (t, s) => named(t, 'month', nameAt(SHORT_MONTHS, s)),
  longMonth: (t, s) => named(t, 'month', nameAt(MONTHS, s)),
  numMonth: (t, s) => keep(t, 'month', twoDigits(s, false), 1, 12),
  zeroMonth: (t, s) => keep(t, 'month', twoDigits(s, true), 1, 12),
  weekday: (t, s) => skipped(nameAt(SHORT_DAYS, s)),
  longWeekday: (t, s) => skipped(nameAt(DAYS, s)),
  day: (t, s) => keep(t, 'day', twoDigits(s, false), 0, 99),
  underDay: (t, s) => keep(t, 'day', twoDigits(unpadded(s, 1), false), 0, 99),
  zeroDay: (t, s) => keep(t, 'day', twoDigits(s, true), 0, 99),
  underYearDay: (t, s) => keep(t, 'yday', threeDigits(unpadded(s, 2), false), 0, 999),
  zeroYearDay: (t, s) => keep(t, 'yday', threeDigits(s, true), 0, 999),
  hour: (t, s) => keep(t, 'hour', twoDigits(s, false), 0, 23),
  hour12: (t, s) => keep(t, 'hour12', twoDigits(s, false), 0, 12),
  zeroHour12: (t, s) => keep(t, 'hour12', twoDigits(s, true), 0, 12),
  minute: (t, s) => keep(t, 'minute', twoDigits(s, false), 0, 59),
  zeroMinute: (t, s) => keep(t, 'minute', twoDigits(s, true), 0, 59),
  second: (t, s, element, after) => looseFraction(t, keep(t, 'second', twoDigits(s, false), 0, 59), after),
  zeroSecond: (t, s, element, after) => looseFraction(t, keep(t, 'second', twoDigits(s, true), 0, 59), after),
  upperHalf: (t, s) => half(t, s, 'AM', 'PM'),
  lowerHalf: (t, s) => half(t, s, 'am', 'pm'),
  zone: readZone,
  offset: readOffset,
  fixedFraction(t, s, { digits }) {
    if (s.length < 1 + digits) return BAD;
    const nanos = fractionOf(s, 1 + digits);
    if (nanos === BAD) return BAD;
    t.nanos = nanos;
    return s.slice(1 + digits);
  },
  fraction(t, s) {
    if (!isMark(s[0]) || !isDigit(s, 1)) return s;
    const size = /^.[0-9]+/.exec(s)[0].length;
    t.nanos = fractionOf(s, size);
    return s.slice(size);
  },
};

// Reads the whole text by the layout into `t`.
function scan(layout, value, t) {
  const cannot = (rest, part) => new Fault(` as ${quoted(layout)}: cannot parse ${quoted(rest)} as ${quoted(part)}`);
  let left = layout;
  let rest = value;
  for (;;) {
    const { prefix, element, text, rest: after } = firstElement(left);
    const stepped = afterPrefix(rest, prefix);
    if (stepped.bad !== undefined) throw cannot(stepped.bad, prefix);
    rest = stepped.rest;
    if (element === undefined) break;
    const next = READERS[element.kind](t, rest, element, after);
    if (next === BAD) throw cannot(rest, text);
    rest = next;
    left = after;
  }
  if (rest !== '') throw new Fault(`: extra text: ${quoted(rest)}`);
}

// Month and day of a day of the year, which must agree with a month and a day the text gave.
function fromYearDay(t) {
  let { yday } = t;
  let month = 1;
  if (leap(t.year) && yday > 60) yday -= 1;
  else if (leap(t.year) && yday === 60) month = 0;
  if (yday < 1 || yday > 365) throw new Fault(': day-of-year out of range');
  for (; month > 0 && yday > monthLength(month, 1); month += 1) yday -= monthLength(month, 1);
  const [m, d] = month === 0 ? [2, 29] : [month, yday];
  if (t.month >= 0 && t.month !== m) throw new Fault(': day-of-year does not match month');
  if (t.day >= 0 && t.day !== d) throw new Fault(': day-of-year does not match day');
  t.month = m;
  t.day = d;
}

function settle(t) {
  if (t.half === 'pm' && t.hour < 12) t.hour += 12;
  else if (t.half === 'am' && t.hour === 12) t.hour = 0;
  if (t.yday >= 0) fromYearDay(t);
  if (t.month < 0) t.month = 1;
  if (t.day < 0) t.day = 1;
  if (t.day < 1 || t.day > monthLength(t.month, t.year)) throw new Fault(': day out of range');
}

/** The nanoseconds since 1970 (a bigint) of the byte string `value` read by `layout`; throws a Fault. */
export function parseTime(layout, value) {
  const t = { year: 0, month: -1, day: -1, yday: -1, hour: 0, minute: 0, second: 0, nanos: 0, half: '', utc: false, offset: 0 };
  scan(layout, value, t);
  settle(t);
  const seconds = dayCount(t.year, t.month, t.day) * 86400 + t.hour * 3600 + t.minute * 60 + t.second - (t.utc ? 0 : t.offset);
  return BigInt(seconds) * SECOND + BigInt(t.nanos);
}
