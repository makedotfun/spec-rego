// L090-time-rfc3339: time.parse_rfc3339_ns, as OPA's topdown/time.go reads a time: Go's time.Parse(time.RFC3339, s)
// (the general parser of Go's time/format.go walking the layout "2006-01-02T15:04:05Z07:00", with its messages), then
// the nanoseconds since the Unix epoch, which must lie within int64 ("time outside of valid range"). The text is read
// as Go reads a string, byte by byte of its UTF-8, and a message quotes it as Go's time package does (any byte outside
// printable ASCII as \xNN). Everything is in UTC on the proleptic Gregorian calendar, in integer arithmetic.
//
// civilOf(ns) is the shared reading of nanoseconds as a UTC civil time, for the other time builtins.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const NS_PER_SECOND = 1000000000n;
const NS_PER_DAY = 86400n * NS_PER_SECOND;
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const DAYS_PER_ERA = 146097;
const EPOCH_SHIFT = 719468; // days from 0000-03-01 to 1970-01-01

/** The days of `month` (1-12) in `year`. */
const daysIn = (year, month) =>
  month === 2 ? (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 29 : 28) : 30 + ((month + (month >> 3)) & 1);

// Days since 1970-01-01 of a valid civil date (H. Hinnant's days_from_civil).
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const doy = Math.floor((153 * (month > 2 ? month - 3 : month + 9) + 2) / 5) + day - 1;
  return era * DAYS_PER_ERA + yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy - EPOCH_SHIFT;
}

/**
 * The UTC civil time of `ns` nanoseconds since the Unix epoch (a bigint): {year, month (1-12), day (1-31), hour,
 * minute, second, nanos, weekday (0 for Sunday, as Go's time.Weekday), yday (1-366, as Go's YearDay)}.
 */
export function civilOf(ns) {
  let days = ns / NS_PER_DAY;
  let rest = ns % NS_PER_DAY;
  if (rest < 0n) {
    rest += NS_PER_DAY;
    days -= 1n;
  }
  const z = Number(days) + EPOCH_SHIFT;
  const era = Math.floor(z / DAYS_PER_ERA);
  const doe = z - era * DAYS_PER_ERA;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const seconds = Number(rest / NS_PER_SECOND);
  const yday = month <= 2 ? day + (month === 2 ? 31 : 0) : doy + 31 + daysIn(year, 2) + 1;
  return {
    year,
    month,
    day,
    hour: Math.floor(seconds / 3600),
    minute: Math.floor(seconds / 60) % 60,
    second: seconds % 60,
    nanos: Number(rest % NS_PER_SECOND),
    weekday: (((Number(days) + 4) % 7) + 7) % 7,
    yday,
  };
}

// The UTF-8 bytes of `s`, as Go holds a string.
function bytesOf(s) {
  const out = [];
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp < 0x80) out.push(cp);
    else if (cp < 0x800) out.push(0xc0 | (cp >> 6), 0x80 | (cp & 63));
    else if (cp < 0x10000) out.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
    else out.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 63), 0x80 | ((cp >> 6) & 63), 0x80 | (cp & 63));
  }
  return out;
}

// Bytes in double quotes as Go's time package quotes them: a control or non-ASCII byte as \xNN, `"` and `\` escaped.
function quoted(bytes) {
  let out = '"';
  for (const b of bytes) {
    if (b < 0x20 || b >= 0x80) out += `\\x${b.toString(16).padStart(2, '0')}`;
    else out += (b === 0x22 || b === 0x5c ? '\\' : '') + String.fromCharCode(b);
  }
  return `${out}"`;
}

// A failed parse, carrying Go's ParseError text.
class Bad {
  constructor(text) {
    this.text = text;
  }
}

// The reader of one value against the layout: `at` is the offset of what is left to read.
class Reader {
  constructor(value) {
    this.v = value;
    this.at = 0;
  }

  digit(k) {
    const b = this.v[this.at + k];
    return b !== undefined && b >= 0x30 && b <= 0x39 ? b - 0x30 : -1;
  }

  // `cannot parse <what is left at from> as <element>`.
  cannot(element, from = this.at) {
    const rest = quoted(this.v.slice(from));
    return new Bad(`parsing time ${quoted(this.v)} as "${LAYOUT}": cannot parse ${rest} as "${element}"`);
  }

  outOfRange(what) {
    return new Bad(`parsing time ${quoted(this.v)}: ${what} out of range`);
  }

  // The layout's literal character `ch` before an element.
  literal(ch) {
    if (this.v[this.at] !== ch.charCodeAt(0)) throw this.cannot(ch);
    this.at += 1;
  }

  // Go's getnum: one or two digits, exactly two when `fixed`; null when there is none.
  number(fixed) {
    const a = this.digit(0);
    if (a < 0) return null;
    const b = this.digit(1);
    if (b < 0) {
      if (fixed) return null;
      this.at += 1;
      return a;
    }
    this.at += 2;
    return a * 10 + b;
  }

  // A two-digit element `element` whose value must be in [min, max], else `what` is out of range.
  field(element, fixed, [min, max, what]) {
    const n = this.number(fixed);
    if (n === null) throw this.cannot(element);
    if (n < min || n > max) throw this.outOfRange(what);
    return n;
  }

  year() {
    let n = 0;
    for (let k = 0; k < 4; k++) {
      const d = this.digit(k);
      if (d < 0) throw this.cannot('2006');
      n = n * 10 + d;
    }
    this.at += 4;
    return n;
  }

  // A fraction of a second after the seconds (`.` or `,` and digits): Go reads at most nine digits of it.
  fraction() {
    const sep = this.v[this.at];
    if ((sep !== 0x2e && sep !== 0x2c) || this.digit(1) < 0) return 0;
    let n = 1;
    let nanos = 0;
    for (; this.digit(n) >= 0; n++) if (n <= 9) nanos = nanos * 10 + this.digit(n);
    this.at += n;
    return nanos * 10 ** Math.max(0, 10 - n);
  }

  // The zone (Z07:00): `Z`, or a sign, two digits, `:` and two digits. The offset in seconds east of UTC.
  zone() {
    const start = this.at;
    if (this.v[start] === 0x5a) {
      this.at += 1;
      return 0;
    }
    if (this.v.length - start < 6 || this.v[start + 3] !== 0x3a) throw this.cannot('Z07:00');
    this.at = start + 1;
    const hour = this.number(true);
    this.at = start + 4;
    const minute = hour === null ? 0 : this.number(true);
    this.at = start + 6;
    if (minute > 60) throw this.outOfRange('time zone offset minute');
    if (hour > 24) throw this.outOfRange('time zone offset hour');
    const sign = this.v[start] === 0x2b ? 1 : this.v[start] === 0x2d ? -1 : 0;
    if (hour === null || minute === null || sign === 0) throw this.cannot('Z07:00', start);
    return sign * (hour * 60 + minute) * 60;
  }
}

// The nanoseconds of `text` read as Go's time.Parse(time.RFC3339, text) reads it; throws a Bad.
function parseRFC3339(text) {
  const r = new Reader(bytesOf(text));
  const year = r.year();
  r.literal('-');
  const month = r.field('01', true, [1, 12, 'month']);
  r.literal('-');
  const day = r.field('02', true, [0, 99, 'day']);
  r.literal('T');
  const hour = r.field('15', false, [0, 23, 'hour']);
  r.literal(':');
  const minute = r.field('04', true, [0, 59, 'minute']);
  r.literal(':');
  const second = r.field('05', true, [0, 59, 'second']);
  const nanos = r.fraction();
  const offset = r.zone();
  if (r.at < r.v.length) throw new Bad(`parsing time ${quoted(r.v)}: extra text: ${quoted(r.v.slice(r.at))}`);
  if (day < 1 || day > daysIn(year, month)) throw r.outOfRange('day');
  const seconds = daysFromCivil(year, month, day) * 86400 + hour * 3600 + minute * 60 + second - offset;
  return BigInt(seconds) * NS_PER_SECOND + BigInt(nanos);
}

function parseRFC3339Ns([value]) {
  const text = operandOf(NAME, 1, value, 'string');
  let ns;
  try {
    ns = parseRFC3339(text);
  } catch (e) {
    if (e instanceof Bad) throw builtinError(NAME, e.text);
    throw e;
  }
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
  return num(ns);
}

defineBuiltin('time.parse_rfc3339_ns', { fn: parseRFC3339Ns });
