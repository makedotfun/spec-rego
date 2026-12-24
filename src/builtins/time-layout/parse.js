// L091-time-layout: Go's time.Parse(layout, value) in UTC, ported from Go's src/time/format.go (parse and
// ParseError.Error). Go reads the layout and the value as bytes: both are UTF-8 byte strings here. Local time is
// UTC, as for OPA in the cases, so a zone name other than UTC (unknown to the local zone) gives the clock time as
// UTC.

import './license.js';
import { LONG_DAYS, LONG_MONTHS, MASK, SHORT_DAYS, SHORT_MONTHS, STD, digitsLen, nextStdChunk } from './layout.js';
import { ZONES, numZone, zoneName } from './zone.js';
import {
  BAD,
  atoi,
  commaOrPeriod,
  daysBefore,
  daysIn,
  getnum,
  getnum3,
  isDigit,
  isLeap,
  lookup,
  parseNanoseconds,
  quote,
  skip,
} from './scan.js';

/** A failure of Go's parse; `message` is Go's ParseError.Error(). */
export class LayoutParseError extends Error {}

// Each reader takes the parse state `p`, the value at the element and the element, sets p.value to the value after
// it, and returns BAD (Go's errBad), a range error's name, or null. `p.layout` is the layout after the element.
const set = (p, field, [n, rest, err]) => {
  p[field] = n;
  p.value = rest;
  return err;
};

function year(p, v) {
  if (v.length < 2) return BAD;
  p.value = v.slice(2);
  const [y, err] = atoi(v.slice(0, 2));
  p.year = y >= 69 ? y + 1900 : y + 2000;
  return err;
}

function longYear(p, v) {
  if (v.length < 4 || !isDigit(v, 0)) return BAD;
  p.value = v.slice(4);
  let err;
  [p.year, err] = atoi(v.slice(0, 4));
  return err;
}

const named = (tab, field) => (p, v) => {
  const err = set(p, field, lookup(tab, v));
  p[field] += 1;
  return err;
};

function numMonth(p, v, std) {
  const err = set(p, 'month', getnum(v, std === STD.zeroMonth));
  return err === null && (p.month <= 0 || p.month > 12) ? 'month' : err;
}

const weekday = (tab) => (p, v) => {
  const [, rest, err] = lookup(tab, v);
  p.value = rest;
  return err;
};

function day(p, v, std) {
  const after = std === STD.underDay && v[0] === ' ' ? v.slice(1) : v;
  return set(p, 'day', getnum(after, std === STD.zeroDay));
}

function yearDay(p, v, std) {
  let after = v;
  for (let i = 0; i < 2; i += 1) if (std === STD.underYearDay && after[0] === ' ') after = after.slice(1);
  return set(p, 'yday', getnum3(after, std === STD.zeroYearDay));
}

const clock = (field, fixedStd, max, name) => (p, v, std) => {
  const err = set(p, field, getnum(v, std === fixedStd));
  return p[field] < 0 || p[field] > max ? name : err;
};

// The seconds, and a fraction after them when the layout's next element is no fraction.
function second(p, v, std) {
  const err = set(p, 'sec', getnum(v, std === STD.zeroSecond));
  if (err !== null) return err;
  if (p.sec >= 60) return 'second';
  const rest = p.value;
  if (rest.length < 2 || !commaOrPeriod(rest[0]) || !isDigit(rest, 1)) return null;
  const next = nextStdChunk(p.layout)[1] & MASK;
  if (next === STD.fracSecond0 || next === STD.fracSecond9) return null;
  let n = 2;
  while (isDigit(rest, n)) n += 1;
  p.value = rest.slice(n);
  return nanos(p, parseNanoseconds(rest, n));
}

function nanos(p, [ns, range, err]) {
  p.nsec = ns;
  return range !== '' ? range : err;
}

const meridiem = (am, pm) => (p, v) => {
  if (v.length < 2) return BAD;
  p.value = v.slice(2);
  const half = v.slice(0, 2);
  if (half === pm) p.pmSet = true;
  else if (half === am) p.amSet = true;
  else return BAD;
  return null;
};

function fracSecond0(p, v, std) {
  const ndigit = 1 + digitsLen(std);
  if (v.length < ndigit) return BAD;
  p.value = v.slice(ndigit);
  return nanos(p, parseNanoseconds(v, ndigit));
}

function fracSecond9(p, v) {
  if (v.length < 2 || !commaOrPeriod(v[0]) || !isDigit(v, 1)) return null;
  let i = 0;
  while (isDigit(v, i + 1)) i += 1;
  p.value = v.slice(1 + i);
  return nanos(p, parseNanoseconds(v, 1 + i));
}

const READERS = new Map([
  [STD.year, year],
  [STD.longYear, longYear],
  [STD.month, named(SHORT_MONTHS, 'month')],
  [STD.longMonth, named(LONG_MONTHS, 'month')],
  [STD.numMonth, numMonth],
  [STD.zeroMonth, numMonth],
  [STD.weekDay, weekday(SHORT_DAYS)],
  [STD.longWeekDay, weekday(LONG_DAYS)],
  [STD.day, day],
  [STD.underDay, day],
  [STD.zeroDay, day],
  [STD.underYearDay, yearDay],
  [STD.zeroYearDay, yearDay],
  [STD.hour, clock('hour', -1, 23, 'hour')],
  [STD.hour12, clock('hour', STD.zeroHour12, 12, 'hour')],
  [STD.zeroHour12, clock('hour', STD.zeroHour12, 12, 'hour')],
  [STD.minute, clock('min', STD.zeroMinute, 59, 'minute')],
  [STD.zeroMinute, clock('min', STD.zeroMinute, 59, 'minute')],
  [STD.second, second],
  [STD.zeroSecond, second],
  [STD.PM, meridiem('AM', 'PM')],
  [STD.pm, meridiem('am', 'pm')],
  [STD.TZ, zoneName],
  [STD.fracSecond0, fracSecond0],
  [STD.fracSecond9, fracSecond9],
  ...[...ZONES.keys()].map((std) => [std, numZone]),
]);

/** Go's ParseError for `p`: "cannot parse <valueElem> as <layoutElem>", or "<value><message>". */
function failure(p, valueElem, layoutElem, message = '') {
  if (message !== '') return new LayoutParseError(`parsing time ${quote(p.avalue)}${message}`);
  const as = `as ${quote(p.alayout)}: cannot parse ${quote(valueElem)} as ${quote(layoutElem)}`;
  return new LayoutParseError(`parsing time ${quote(p.avalue)} ${as}`);
}

// The month and day of the year's day p.yday, checked against a month and day also read.
function fromYearDay(p) {
  let yday = p.yday;
  let m = 0;
  let d = 0;
  if (isLeap(p.year)) {
    if (yday === 31 + 29) {
      m = 2;
      d = 29;
    } else if (yday > 31 + 29) yday -= 1;
  }
  if (yday < 1 || yday > 365) throw failure(p, p.value, '', ': day-of-year out of range');
  if (m === 0) {
    m = Math.trunc((yday - 1) / 31) + 1;
    if (daysBefore(m + 1) < yday) m += 1;
    d = yday - daysBefore(m);
  }
  if (p.month >= 0 && p.month !== m) throw failure(p, p.value, '', ': day-of-year does not match month');
  if (p.day >= 0 && p.day !== d) throw failure(p, p.value, '', ': day-of-year does not match day');
  p.month = m;
  p.day = d;
}

// The fields of the layout, read from the value in turn.
function readFields(p) {
  for (;;) {
    const [prefix, std, suffix] = nextStdChunk(p.layout);
    const stdstr = p.layout.slice(prefix.length, p.layout.length - suffix.length);
    const [rest, skipped] = skip(p.value, prefix);
    p.value = rest;
    if (skipped !== null) throw failure(p, p.value, prefix);
    if (std === 0) {
      if (p.value.length !== 0) throw failure(p, p.value, '', `: extra text: ${quote(p.value)}`);
      return;
    }
    p.layout = suffix;
    const hold = p.value;
    const outcome = READERS.get(std & MASK)(p, hold, std);
    if (typeof outcome === 'string') throw failure(p, p.value, stdstr, `: ${outcome} out of range`);
    if (outcome === BAD) throw failure(p, hold, stdstr);
  }
}

/**
 * Go's time.Parse(layout, value) with Local as UTC, for byte strings: {time: {year, month, day, hour, minute,
 * second, nanos}, offset} (the offset in seconds east of UTC), or throws a LayoutParseError with Go's message.
 */
export function parse(layout, value) {
  const p = {
    alayout: layout,
    avalue: value,
    layout,
    value,
    year: 0,
    month: -1,
    day: -1,
    yday: -1,
    hour: 0,
    min: 0,
    sec: 0,
    nsec: 0,
    utc: false,
    zoneOffset: -1,
    zoneName: '',
    amSet: false,
    pmSet: false,
  };
  readFields(p);
  if (p.pmSet && p.hour < 12) p.hour += 12;
  else if (p.amSet && p.hour === 12) p.hour = 0;
  if (p.yday >= 0) fromYearDay(p);
  else {
    if (p.month < 0) p.month = 1;
    if (p.day < 0) p.day = 1;
  }
  if (p.day < 1 || p.day > daysIn(p.month, p.year)) throw failure(p, p.value, '', ': day out of range');
  const time = { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.min, second: p.sec, nanos: p.nsec };
  // Go's sentinel: an offset of -1 second reads as no offset at all.
  return { time, offset: !p.utc && p.zoneOffset !== -1 ? p.zoneOffset : 0 };
}
