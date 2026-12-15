// L090-time-rfc3339: time.parse_rfc3339_ns in UTC, and civilOf(ns) for the later time leaves.
//
// OPA calls Go's time.Parse(time.RFC3339, value): a strict fast path, then the generic layout parser, whose
// leniencies (a one-digit hour, a comma before the fraction, a zone offset of +24:00 or +23:60) and whose
// ParseError messages are reproduced here. The result is nanoseconds since the epoch, refused outside the
// int64 window with `time outside of valid range`. Calendar arithmetic is exact integer math (the civil
// calendar of Howard Hinnant's algorithms), so years 0000..9999 and negative instants behave as Go's do.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const DAY_NS = 86400n * 1000000000n;

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysIn = (month, year) => (month === 2 && isLeap(year) ? 29 : MONTH_DAYS[month - 1]);
const isDigit = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';

/** Days from 1970-01-01 to year-month-day (proleptic Gregorian, year may be 0). */
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The UTC civil time of `ns` nanoseconds since the epoch (a bigint): Go's Date/Clock/Weekday/YearDay parts. */
export function civilOf(ns) {
  const days = ns >= 0n || ns % DAY_NS === 0n ? ns / DAY_NS : ns / DAY_NS - 1n;
  let rest = ns - days * DAY_NS;
  const hour = Number(rest / 3600000000000n);
  rest %= 3600000000000n;
  const minute = Number(rest / 60000000000n);
  rest %= 60000000000n;
  const second = Number(rest / 1000000000n);
  const nanos = Number(rest % 1000000000n);
  const z = Number(days) + 719468;
  const era = Math.floor(z / 146097);
  const doe = z - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  const year = yoe + era * 400 + (month <= 2 ? 1 : 0);
  const weekday = ((Number(days) % 7) + 11) % 7; // 1970-01-01 was a Thursday; Sunday is 0, as in Go.
  let yday = day;
  for (let m = 1; m < month; m++) yday += daysIn(m, year);
  return { year, month, day, hour, minute, second, nanos, weekday, yday };
}

/** Go time.quote: printable ASCII as it stands, anything else as \xNN of its UTF-8 bytes. */
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const code = ch.codePointAt(0);
    if (code >= 0x20 && code < 0x7f) {
      out += ch === '"' || ch === '\\' ? `\\${ch}` : ch;
    } else {
      for (const byte of utf8Bytes(code)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

function utf8Bytes(code) {
  if (code < 0x80) return [code];
  if (code < 0x800) return [0xc0 | (code >> 6), 0x80 | (code & 0x3f)];
  if (code < 0x10000) return [0xe0 | (code >> 12), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f)];
  return [0xf0 | (code >> 18), 0x80 | ((code >> 12) & 0x3f), 0x80 | ((code >> 6) & 0x3f), 0x80 | (code & 0x3f)];
}

const fail = (message) => {
  throw builtinError(NAME, message);
};
const cannotParse = (value, layoutElem, valueElem) =>
  fail(`parsing time ${quote(value)} as ${quote(LAYOUT)}: cannot parse ${quote(valueElem)} as ${quote(layoutElem)}`);
const outOfRange = (value, what) => fail(`parsing time ${quote(value)}: ${what} out of range`);

/** Go's getnum: one or two digits (fixed forces two); returns [number, rest] or null. */
function getnum(s, fixed) {
  if (!isDigit(s, 0)) return null;
  if (!isDigit(s, 1)) return fixed ? null : [Number(s[0]), s.slice(1)];
  return [Number(s.slice(0, 2)), s.slice(2)];
}

/** One layout chunk: a literal prefix, then a number field; `range` names the range error, if any. */
function field(value, rest, prefix, elem, fixed, range) {
  if (!rest.startsWith(prefix)) cannotParse(value, prefix, rest);
  const got = getnum(rest.slice(prefix.length), fixed);
  if (got === null) cannotParse(value, elem, rest.slice(prefix.length));
  if (range !== null && range[1](got[0])) outOfRange(value, range[0]);
  return got;
}

function parseYear(value, rest) {
  if (rest.length < 4 || !isDigit(rest, 0) || !/^[0-9]{4}$/.test(rest.slice(0, 4))) {
    cannotParse(value, '2006', rest);
  }
  return [Number(rest.slice(0, 4)), rest.slice(4)];
}

/** The fractional second after the seconds field: '.' or ',' and digits, truncated to nanoseconds. */
function parseFraction(rest) {
  if (rest.length < 2 || (rest[0] !== '.' && rest[0] !== ',') || !isDigit(rest, 1)) return [0, rest];
  let n = 2;
  while (isDigit(rest, n)) n++;
  const digits = rest.slice(1, n);
  return [Number((digits + '000000000').slice(0, 9)), rest.slice(n)];
}

/** The Z07:00 zone: 'Z', or a signed HH:MM offset (Go's generic parser allows 24 hours and 60 minutes). */
function parseZone(value, rest) {
  if (rest.startsWith('Z')) return [0, rest.slice(1)];
  if (rest.length < 6 || rest[3] !== ':') cannotParse(value, 'Z07:00', rest);
  const sign = rest[0];
  const hr = getnum(rest.slice(1, 3), true);
  const mm = hr === null ? null : getnum(rest.slice(4, 6), true);
  if (mm === null) cannotParse(value, 'Z07:00', rest);
  if (hr[0] > 24) outOfRange(value, 'time zone offset hour');
  if (mm[0] > 60) outOfRange(value, 'time zone offset minute');
  if (sign !== '+' && sign !== '-') cannotParse(value, 'Z07:00', rest);
  const offset = (hr[0] * 60 + mm[0]) * 60;
  return [sign === '-' ? -offset : offset, rest.slice(6)];
}

function parseRFC3339(value) {
  let rest = value;
  let year;
  let month;
  let day;
  let hour;
  let minute;
  let second;
  [year, rest] = parseYear(value, rest);
  [month, rest] = field(value, rest, '-', '01', true, ['month', (m) => m <= 0 || m > 12]);
  [day, rest] = field(value, rest, '-', '02', true, null);
  [hour, rest] = field(value, rest, 'T', '15', false, ['hour', (h) => h >= 24]);
  [minute, rest] = field(value, rest, ':', '04', true, ['minute', (m) => m >= 60]);
  [second, rest] = field(value, rest, ':', '05', true, ['second', (s) => s >= 60]);
  let nanos;
  [nanos, rest] = parseFraction(rest);
  let offset;
  [offset, rest] = parseZone(value, rest);
  if (rest !== '') fail(`parsing time ${quote(value)}: extra text: ${quote(rest)}`);
  if (day < 1 || day > daysIn(month, year)) outOfRange(value, 'day');
  const days = BigInt(daysFromCivil(year, month, day));
  const secs = days * 86400n + BigInt(hour * 3600 + minute * 60 + second - offset);
  return secs * 1000000000n + BigInt(nanos);
}

defineBuiltin(NAME, {
  fn: ([value]) => {
    const text = operandOf(NAME, 1, value, 'string');
    const ns = parseRFC3339(text);
    if (ns < MIN_NS || ns > MAX_NS) fail('time outside of valid range');
    return num(ns);
  },
});
