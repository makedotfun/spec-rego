// L091-time-layout: Go time.Parse field handlers (time/format.go parse switch cases),
// operating on the parse state object from ./parse.js.

import {
  LONG_DAYS, LONG_MONTHS, SHORT_DAYS, SHORT_MONTHS,
  atoi, getnum, getnum3, isDigit, lookup, nextStdChunk,
} from './layout.js';
import { parseTzName, parseZone } from './parse-zone.js';

function fail(st) {
  st.err = true;
}

function parseYear(st) {
  const v = st.value;
  if (v.length < 2) {
    fail(st);
    return;
  }
  const p = v.slice(0, 2);
  st.value = v.slice(2);
  const r = atoi(p);
  st.year = r.val;
  if (r.err) {
    fail(st);
    return;
  }
  st.year += st.year >= 69 ? 1900 : 2000;
}

function parseLongYear(st) {
  const v = st.value;
  if (v.length < 4 || !isDigit(v, 0)) {
    fail(st);
    return;
  }
  st.value = v.slice(4);
  const r = atoi(v.slice(0, 4));
  st.year = r.val;
  if (r.err) fail(st);
}

function parseMonthName(st, code) {
  const table = code === 'longMonth' ? LONG_MONTHS : SHORT_MONTHS;
  const r = lookup(table, st.value);
  st.value = r.rest;
  if (r.err) fail(st);
  st.month = r.index + 1;
}

function parseMonthNum(st, code) {
  const r = getnum(st.value, code === 'zeroMonth');
  st.value = r.rest;
  st.month = r.val;
  if (r.err) {
    fail(st);
    return;
  }
  if (r.val <= 0 || r.val > 12) st.rangeErr = 'month';
}

function parseWeekday(st, code) {
  const r = lookup(code === 'longWeekDay' ? LONG_DAYS : SHORT_DAYS, st.value);
  st.value = r.rest;
  if (r.err) fail(st);
}

function parseDay(st, code) {
  if (code === 'underDay' && st.value.length > 0 && st.value[0] === ' ') st.value = st.value.slice(1);
  const r = getnum(st.value, code === 'zeroDay');
  st.value = r.rest;
  st.day = r.val;
  if (r.err) fail(st);
}

function parseYday(st, code) {
  if (code === 'underYearDay') {
    for (let i = 0; i < 2; i += 1) {
      if (st.value.length > 0 && st.value[0] === ' ') st.value = st.value.slice(1);
    }
  }
  const r = getnum3(st.value, code === 'zeroYearDay');
  st.value = r.rest;
  st.yday = r.val;
  if (r.err) fail(st);
}

function parseHour(st, code) {
  const r = getnum(st.value, code === 'zeroHour12');
  st.value = r.rest;
  st.hour = r.val;
  if (r.err) fail(st);
  if (code === 'hour') {
    if (r.val < 0 || r.val >= 24) st.rangeErr = 'hour';
  } else if (r.val < 0 || r.val > 12) st.rangeErr = 'hour';
}

function parseMinute(st, code) {
  const r = getnum(st.value, code === 'zeroMinute');
  st.value = r.rest;
  st.min = r.val;
  if (r.err) fail(st);
  if (r.val < 0 || r.val >= 60) st.rangeErr = 'minute';
}

function parseNanoseconds(text, nbytes) {
  if (text[0] !== '.' && text[0] !== ',') return { ns: 0, range: '', err: true };
  let slice = text;
  let n = nbytes;
  if (n > 10) {
    slice = text.slice(0, 10);
    n = 10;
  }
  const r = atoi(slice.slice(1, n));
  if (r.err) return { ns: 0, range: '', err: true };
  if (r.val < 0) return { ns: 0, range: 'fractional second', err: false };
  let ns = r.val;
  for (let i = 10 - n; i > 0; i -= 1) ns *= 10;
  return { ns, range: '', err: false };
}

function implicitFraction(st) {
  const v = st.value;
  if (v.length < 2 || (v[0] !== '.' && v[0] !== ',') || !isDigit(v, 1)) return;
  const nextCode = nextStdChunk(st.layout).code;
  if (nextCode === 'frac0' || nextCode === 'frac9') return;
  let n = 2;
  while (n < v.length && isDigit(v, n)) n += 1;
  const f = parseNanoseconds(v, n);
  st.nsec = f.ns;
  st.rangeErr = f.range;
  if (f.err) fail(st);
  st.value = v.slice(n);
}

function parseSecond(st, code) {
  const r = getnum(st.value, code === 'zeroSecond');
  st.value = r.rest;
  st.sec = r.val;
  if (r.err) {
    fail(st);
    return;
  }
  if (r.val < 0 || r.val >= 60) {
    st.rangeErr = 'second';
    return;
  }
  implicitFraction(st);
}

function parseAmPm(st, code) {
  if (st.value.length < 2) {
    fail(st);
    return;
  }
  const p = st.value.slice(0, 2);
  st.value = st.value.slice(2);
  if (code === 'PM') {
    if (p === 'PM') st.pmSet = true;
    else if (p === 'AM') st.amSet = true;
    else fail(st);
  } else if (p === 'pm') st.pmSet = true;
  else if (p === 'am') st.amSet = true;
  else fail(st);
}

function parseFrac0(st, code, tok) {
  const ndigit = 1 + tok.digits;
  if (st.value.length < ndigit) {
    fail(st);
    return;
  }
  const f = parseNanoseconds(st.value, ndigit);
  st.value = st.value.slice(ndigit);
  st.nsec = f.ns;
  st.rangeErr = f.range;
  if (f.err) fail(st);
}

function parseFrac9(st) {
  const v = st.value;
  if (v.length < 2 || (v[0] !== '.' && v[0] !== ',') || !isDigit(v, 1)) return;
  let i = 0;
  while (i + 1 < v.length && isDigit(v, i + 1)) i += 1;
  const f = parseNanoseconds(v, 1 + i);
  st.value = v.slice(1 + i);
  st.nsec = f.ns;
  st.rangeErr = f.range;
  if (f.err) fail(st);
}

export const HANDLERS = {
  year: parseYear,
  longYear: parseLongYear,
  month: parseMonthName,
  longMonth: parseMonthName,
  numMonth: parseMonthNum,
  zeroMonth: parseMonthNum,
  weekDay: parseWeekday,
  longWeekDay: parseWeekday,
  day: parseDay,
  underDay: parseDay,
  zeroDay: parseDay,
  underYearDay: parseYday,
  zeroYearDay: parseYday,
  hour: parseHour,
  hour12: parseHour,
  zeroHour12: parseHour,
  minute: parseMinute,
  zeroMinute: parseMinute,
  second: parseSecond,
  zeroSecond: parseSecond,
  PM: parseAmPm,
  pm: parseAmPm,
  tz: parseTzName,
  iso8601TZ: parseZone,
  iso8601SecondsTZ: parseZone,
  iso8601ShortTZ: parseZone,
  iso8601ColonTZ: parseZone,
  iso8601ColonSecondsTZ: parseZone,
  numTZ: parseZone,
  numSecondsTz: parseZone,
  numShortTZ: parseZone,
  numColonTZ: parseZone,
  numColonSecondsTZ: parseZone,
  frac0: parseFrac0,
  frac9: parseFrac9,
};
