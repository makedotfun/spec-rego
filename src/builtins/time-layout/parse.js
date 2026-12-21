// Go's time.Parse (time/format.go parse()): the layout's chunks are matched against the value one by one, literal
// text with skip(), each field by its own rule, the result Go's own ParseError message letter for letter:
// `parsing time "<value>" as "<layout>": cannot parse "<rest>" as "<chunk>"`, or `parsing time "<value>": <what>
// out of range`, `: extra text: "<rest>"`, `: day-of-year does not match month`. Fields Go leaves unset default as
// Go's do (month and day 1); a zone offset shifts the civil time to UTC as Go's Date() does, and a zone
// abbreviation Go cannot place in the local zone counts as offset zero (GMT+h as h hours), as Go's does.

import {
  DAYS_BEFORE, LONG_DAY_NAMES, LONG_MONTH_NAMES, NS_PER_SEC, SHORT_DAY_NAMES, SHORT_MONTH_NAMES, daysIn, isLeap,
  nanosOfCivil,
} from './calendar.js';
import { STD, goQuote, nextStdChunk } from './layout.js';
import { ZONE_SHAPE, Z_OK, atoi, commaOrPeriod, getnum, getnum3, isDigit, lookup, parseTimeZone, skip } from './scan.js';

/** OPA's words for a timestamp operand that is neither a number nor an array. */
export const EITHER = 'either number (ns) or [number (ns), string (tz)]';

class LayoutParser {
  constructor(layout, value) {
    this.alayout = layout;
    this.avalue = value;
    this.layout = layout;
    this.value = value;
    Object.assign(this, { year: 0, month: -1, day: -1, yday: -1, hour: 0, min: 0, sec: 0, nsec: 0 });
    Object.assign(this, { utc: false, zoneOffset: -1, zoneName: '', amSet: false, pmSet: false, rangeErr: '', err: false });
  }

  fail(layoutElem, valueElem, message) {
    if (message !== '') return new Error(`parsing time ${goQuote(this.avalue)}${message}`);
    const what = `cannot parse ${goQuote(valueElem)} as ${goQuote(layoutElem)}`;
    return new Error(`parsing time ${goQuote(this.avalue)} as ${goQuote(this.alayout)}: ${what}`);
  }

  run() {
    for (;;) {
      const { prefix, std, suffix, digits } = nextStdChunk(this.layout);
      const stdstr = this.layout.slice(prefix.length, this.layout.length - suffix.length);
      const [rest, ok] = skip(this.value, prefix);
      if (!ok) throw this.fail(prefix, rest, '');
      this.value = rest;
      if (std === 0) {
        if (this.value.length !== 0) throw this.fail('', this.value, `: extra text: ${goQuote(this.value)}`);
        break;
      }
      this.layout = suffix;
      const hold = this.value;
      FIELDS[std](this, std, digits);
      if (this.rangeErr !== '') throw this.fail(stdstr, this.value, `: ${this.rangeErr} out of range`);
      if (this.err) throw this.fail(stdstr, hold, '');
    }
    return this.finish();
  }

  // take: a getnum/getnum3 result into `field`, or the error.
  take(got, field) {
    if (got === null) {
      this.err = true;
      return false;
    }
    [this[field], this.value] = got;
    return true;
  }

  // yearDigits: the two- or four-digit year at the start of the value, through Go's atoi.
  yearDigits(width) {
    if (this.value.length < width || (width === 4 && !isDigit(this.value, 0))) {
      this.err = true;
      return;
    }
    const y = atoi(this.value.slice(0, width));
    this.value = this.value.slice(width);
    if (y === null) this.err = true;
    else if (width === 4) this.year = y;
    else this.year = y >= 69 ? y + 1900 : y + 2000;
  }

  named(table, isMonth) {
    const got = lookup(table, this.value);
    if (got === null) {
      this.err = true;
      return;
    }
    if (isMonth) this.month = got[0] + 1;
    this.value = got[1];
  }

  numMonth(fixed) {
    if (this.take(getnum(this.value, fixed), 'month') && (this.month <= 0 || this.month > 12)) this.rangeErr = 'month';
  }

  dayOfMonth(std) {
    if (std === STD.UNDER_DAY && this.value[0] === ' ') this.value = this.value.slice(1);
    this.take(getnum(this.value, std === STD.ZERO_DAY), 'day');
  }

  dayOfYear(std) {
    for (let i = 0; i < 2; i += 1) {
      if (std === STD.UNDER_YEAR_DAY && this.value[0] === ' ') this.value = this.value.slice(1);
    }
    this.take(getnum3(this.value, std === STD.ZERO_YEAR_DAY), 'yday');
  }

  // clock: an hour or minute field; `limit` is the first value out of range, `what` the range error's word.
  clock(field, fixed, limit, what) {
    this.take(getnum(this.value, fixed), field);
    if (this[field] >= limit) this.rangeErr = what;
  }

  // nanoseconds: Go's parseNanoseconds over the first `nbytes` bytes of the value (a separator then digits).
  nanoseconds(nbytes) {
    const v = this.value;
    if (!commaOrPeriod(v[0])) {
      this.err = true;
      return;
    }
    const n = Math.min(nbytes, 10);
    const ns = atoi(v.slice(1, n));
    if (ns === null) this.err = true;
    else if (ns < 0) this.rangeErr = 'fractional second';
    else this.nsec = ns * 10 ** (10 - n);
  }

  seconds(fixed) {
    if (!this.take(getnum(this.value, fixed), 'sec')) return;
    if (this.sec >= 60) {
      this.rangeErr = 'second';
      return;
    }
    const v = this.value;
    if (v.length < 2 || !commaOrPeriod(v[0]) || !isDigit(v, 1)) return;
    const next = nextStdChunk(this.layout).std;
    if (next === STD.FRAC_SECOND0 || next === STD.FRAC_SECOND9) return;
    let n = 2;
    while (n < v.length && isDigit(v, n)) n += 1;
    this.nanoseconds(n);
    this.value = v.slice(n);
  }

  fixedFraction(digits) {
    const ndigit = 1 + digits;
    if (this.value.length < ndigit) {
      this.err = true;
      return;
    }
    this.nanoseconds(ndigit);
    this.value = this.value.slice(ndigit);
  }

  anyFraction() {
    const v = this.value;
    if (v.length < 2 || !commaOrPeriod(v[0]) || !isDigit(v, 1)) return;
    let i = 0;
    while (i + 1 < v.length && isDigit(v, i + 1)) i += 1;
    this.nanoseconds(1 + i);
    this.value = v.slice(1 + i);
  }

  meridiem(pm, am) {
    if (this.value.length < 2) {
      this.err = true;
      return;
    }
    const p = this.value.slice(0, 2);
    this.value = this.value.slice(2);
    if (p === pm) this.pmSet = true;
    else if (p === am) this.amSet = true;
    else this.err = true;
  }

  abbreviation() {
    const v = this.value;
    if (v.startsWith('UTC')) {
      this.utc = true;
      this.value = v.slice(3);
      return;
    }
    const n = parseTimeZone(v);
    if (n === 0) {
      this.err = true;
      return;
    }
    this.zoneName = v.slice(0, n);
    this.value = v.slice(n);
  }

  numericZone(std) {
    const v = this.value;
    if (Z_OK.has(std) && v[0] === 'Z') {
      this.utc = true;
      this.value = v.slice(1);
      return;
    }
    const shape = ZONE_SHAPE[std];
    if (v.length < shape.len || shape.colons.some((i) => v[i] !== ':')) {
      this.err = true;
      return;
    }
    const part = (at) => (at < 0 ? [0, ''] : getnum(v.slice(at, at + 2), true));
    const got = [shape.h, shape.m, shape.s].map(part);
    if (got.includes(null)) this.err = true;
    const [h, m, s] = got.map((x) => (x === null ? 0 : x[0]));
    if (h > 24) this.rangeErr = 'time zone offset hour';
    if (m > 60) this.rangeErr = 'time zone offset minute';
    if (s > 60) this.rangeErr = 'time zone offset second';
    this.zoneOffset = (h * 60 + m) * 60 + s;
    if (v[0] === '-') this.zoneOffset = -this.zoneOffset;
    else if (v[0] !== '+') this.err = true;
    this.value = v.slice(shape.len);
  }

  // dayFromYearDay: Go's conversion of a day of the year into month and day, checked against any parsed ones.
  dayFromYearDay() {
    let yd = this.yday;
    let m = 0;
    let d = 0;
    if (isLeap(this.year)) {
      if (yd === 31 + 29) [m, d] = [2, 29];
      else if (yd > 31 + 29) yd -= 1;
    }
    if (yd < 1 || yd > 365) throw this.fail('', this.value, ': day-of-year out of range');
    if (m === 0) {
      m = Math.floor((yd - 1) / 31) + 1;
      if (DAYS_BEFORE[m] < yd) m += 1;
      d = yd - DAYS_BEFORE[m - 1];
    }
    if (this.month >= 0 && this.month !== m) throw this.fail('', this.value, ': day-of-year does not match month');
    this.month = m;
    if (this.day >= 0 && this.day !== d) throw this.fail('', this.value, ': day-of-year does not match day');
    this.day = d;
  }

  finish() {
    if (this.pmSet && this.hour < 12) this.hour += 12;
    else if (this.amSet && this.hour === 12) this.hour = 0;
    if (this.yday >= 0) {
      this.dayFromYearDay();
    } else {
      if (this.month < 0) this.month = 1;
      if (this.day < 0) this.day = 1;
    }
    if (this.day < 1 || this.day > daysIn(this.month, this.year)) throw this.fail('', this.value, ': day out of range');
    const utc = nanosOfCivil(this.year, this.month, this.day, this.hour, this.min, this.sec, this.nsec);
    if (this.utc) return utc;
    if (this.zoneOffset !== -1) return utc - BigInt(this.zoneOffset) * NS_PER_SEC;
    return utc - BigInt(namedOffset(this.zoneName)) * NS_PER_SEC;
  }
}

// namedOffset: what Go makes of an abbreviation it cannot place: GMT+h is h hours, anything else offset zero.
function namedOffset(name) {
  if (name.length > 3 && name.startsWith('GMT')) return (atoi(name.slice(3)) ?? 0) * 3600;
  return 0;
}

const FIELDS = {
  [STD.YEAR]: (p) => p.yearDigits(2),
  [STD.LONG_YEAR]: (p) => p.yearDigits(4),
  [STD.MONTH]: (p) => p.named(SHORT_MONTH_NAMES, true),
  [STD.LONG_MONTH]: (p) => p.named(LONG_MONTH_NAMES, true),
  [STD.NUM_MONTH]: (p) => p.numMonth(false),
  [STD.ZERO_MONTH]: (p) => p.numMonth(true),
  [STD.WEEK_DAY]: (p) => p.named(SHORT_DAY_NAMES, false),
  [STD.LONG_WEEK_DAY]: (p) => p.named(LONG_DAY_NAMES, false),
  [STD.DAY]: (p, std) => p.dayOfMonth(std),
  [STD.UNDER_DAY]: (p, std) => p.dayOfMonth(std),
  [STD.ZERO_DAY]: (p, std) => p.dayOfMonth(std),
  [STD.UNDER_YEAR_DAY]: (p, std) => p.dayOfYear(std),
  [STD.ZERO_YEAR_DAY]: (p, std) => p.dayOfYear(std),
  [STD.HOUR]: (p) => p.clock('hour', false, 24, 'hour'),
  [STD.HOUR12]: (p) => p.clock('hour', false, 13, 'hour'),
  [STD.ZERO_HOUR12]: (p) => p.clock('hour', true, 13, 'hour'),
  [STD.MINUTE]: (p) => p.clock('min', false, 60, 'minute'),
  [STD.ZERO_MINUTE]: (p) => p.clock('min', true, 60, 'minute'),
  [STD.SECOND]: (p) => p.seconds(false),
  [STD.ZERO_SECOND]: (p) => p.seconds(true),
  [STD.PM]: (p) => p.meridiem('PM', 'AM'),
  [STD.pm]: (p) => p.meridiem('pm', 'am'),
  [STD.TZ]: (p) => p.abbreviation(),
  [STD.FRAC_SECOND0]: (p, std, digits) => p.fixedFraction(digits),
  [STD.FRAC_SECOND9]: (p) => p.anyFraction(),
};
for (const std of Object.keys(ZONE_SHAPE)) FIELDS[std] = (p) => p.numericZone(Number(std));

/**
 * Go's time.Parse(layout, value): the instant as nanoseconds since the epoch (a bigint, unchecked against the
 * int64 range); a failure throws an Error carrying Go's ParseError message.
 */
export function parseLayout(layout, value) {
  return new LayoutParser(layout, value).run();
}
