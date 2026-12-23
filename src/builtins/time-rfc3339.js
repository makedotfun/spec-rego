// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// OPA v1.23.0 (v1/topdown/time.go builtinTimeParseRFC3339Nanos) is Go's time.Parse(time.RFC3339, value)
// followed by toSafeUnixNano: the layout is "2006-01-02T15:04:05Z07:00", and a result outside the int64
// nanosecond range is the builtin error "time outside of valid range". Go's Parse first tries its strict
// RFC 3339 fast path and falls back to the generic layout parser, which is the wider of the two: it takes a
// one-digit hour ("15" is not fixed width), a fractional second after the seconds field with a comma or a
// period and any number of digits (truncated to nanoseconds), and a zone offset of up to 24:60. Everything
// the fast path accepts the generic parser accepts with the same value, so this is the generic parser for
// this one layout, with Go's ParseError messages letter for letter: "cannot parse <rest> as <layout piece>",
// ": <field> out of range" for a month, hour, minute, second or zone offset outside its range (checked as
// the field is read, before what follows it), ": day out of range" once the whole text is read, and
// ": extra text: <rest>" for anything after the zone. The day is the one field with no range of its own
// while reading: "2023-02-29" reads fine and fails at the end, as Go's does.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const DAY_NS = 86400n * 1000000000n;

/** Go's time quote: printable ASCII as itself (quote and backslash escaped), every other byte as \xNN. */
function quote(s) {
  let out = '"';
  for (const ch of s) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x20 && cp < 0x80) {
      out += (ch === '"' || ch === '\\' ? '\\' : '') + ch;
    } else {
      for (const byte of utf8(ch)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    }
  }
  return `${out}"`;
}

/** The UTF-8 bytes of one code point. */
function utf8(ch) {
  const cp = ch.codePointAt(0);
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

const isDigit = (s, i) => i < s.length && s[i] >= '0' && s[i] <= '9';
const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysIn = (month, year) => [31, isLeap(year) ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];

/** Days from 1970-01-01 to year-month-day (proleptic Gregorian), as a bigint. */
function daysFromCivil(year, month, day) {
  const y = BigInt(year) - (month <= 2 ? 1n : 0n);
  const era = floorDiv(y, 400n);
  const yoe = y - era * 400n;
  const mp = BigInt((month + 9) % 12);
  const doy = (153n * mp + 2n) / 5n + BigInt(day) - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

/** a / b rounded toward negative infinity (b positive). */
function floorDiv(a, b) {
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

/** The two ParseError shapes for `s`: cannot parse a rest as a layout piece, or a field out of range. */
function failures(s) {
  return {
    cannot: (rest, piece) => {
      throw builtinError(NAME,
        `parsing time ${quote(s)} as ${quote(LAYOUT)}: cannot parse ${quote(rest)} as ${quote(piece)}`);
    },
    outOfRange: (field) => {
      throw builtinError(NAME, `parsing time ${quote(s)}: ${field} out of range`);
    },
  };
}

/** Go's getnum: one or two digits, exactly two when fixed. Answers [value, rest] or null. */
function getnum(rest, fixed) {
  if (!isDigit(rest, 0)) return null;
  if (!isDigit(rest, 1)) return fixed ? null : [Number(rest[0]), rest.slice(1)];
  return [Number(rest.slice(0, 2)), rest.slice(2)];
}

/** A numeric field of the layout, or Go's cannot-parse error for it. */
function field(rest, piece, fixed, fail) {
  const got = getnum(rest, fixed);
  if (got === null) fail.cannot(rest, piece);
  return got;
}

/** A literal piece of the layout ("-", "T", ":"), or Go's cannot-parse error for it. */
function literal(rest, piece, fail) {
  if (rest[0] !== piece) fail.cannot(rest, piece);
  return rest.slice(1);
}

/** "2006-01-02" at the head of `rest`: the date and what follows it. The month's range is checked here. */
function readDate(rest, fail) {
  if (rest.length < 4 || !isDigit(rest, 0) || !/^[0-9]{4}$/.test(rest.slice(0, 4))) fail.cannot(rest, '2006');
  const year = Number(rest.slice(0, 4));
  let month;
  [month, rest] = field(literal(rest.slice(4), '-', fail), '01', true, fail);
  if (month <= 0 || month > 12) fail.outOfRange('month');
  let day;
  [day, rest] = field(literal(rest, '-', fail), '02', true, fail);
  return { year, month, day, rest };
}

/** "T15:04:05" and a fractional second the layout does not name: the clock and what follows it. */
function readTime(rest, fail) {
  let hour;
  [hour, rest] = field(literal(rest, 'T', fail), '15', false, fail);
  if (hour >= 24) fail.outOfRange('hour');
  let minute;
  [minute, rest] = field(literal(rest, ':', fail), '04', true, fail);
  if (minute >= 60) fail.outOfRange('minute');
  let second;
  [second, rest] = field(literal(rest, ':', fail), '05', true, fail);
  if (second >= 60) fail.outOfRange('second');

  // Comma or period, then a maximal run of digits, truncated to nanoseconds.
  let nanos = 0;
  if (rest.length >= 2 && (rest[0] === '.' || rest[0] === ',') && isDigit(rest, 1)) {
    let n = 2;
    while (isDigit(rest, n)) n += 1;
    nanos = Number(`${rest.slice(1, n)}000000000`.slice(0, 9));
    rest = rest.slice(n);
  }
  return { hour, minute, second, nanos, rest };
}

/** "Z07:00": Z, or a signed offset of up to 24:60 (Go's range test is > rather than >=). */
function readZone(rest, fail) {
  if (rest[0] === 'Z') return { offset: 0, rest: rest.slice(1) };
  const hold = rest;
  if (rest.length < 6 || rest[3] !== ':') fail.cannot(hold, 'Z07:00');
  const hr = getnum(rest.slice(1, 3), true);
  const mm = hr === null ? null : getnum(rest.slice(4, 6), true);
  if (mm === null) fail.cannot(hold, 'Z07:00');
  let range = '';
  if (hr[0] > 24) range = 'time zone offset hour';
  if (mm[0] > 60) range = 'time zone offset minute';
  if (range !== '') fail.outOfRange(range);
  if (rest[0] !== '+' && rest[0] !== '-') fail.cannot(hold, 'Z07:00');
  const offset = (hr[0] * 60 + mm[0]) * 60 * (rest[0] === '-' ? -1 : 1);
  return { offset, rest: rest.slice(6) };
}

/**
 * Go's time.Parse(time.RFC3339, s) as nanoseconds since the epoch (a bigint, unchecked against int64):
 * the generic layout parser for "2006-01-02T15:04:05Z07:00". Throws the builtin error Go's ParseError
 * becomes in OPA.
 */
function parseRFC3339(s) {
  const fail = failures(s);
  const date = readDate(s, fail);
  const time = readTime(date.rest, fail);
  const zone = readZone(time.rest, fail);
  if (zone.rest !== '') {
    throw builtinError(NAME, `parsing time ${quote(s)}: extra text: ${quote(zone.rest)}`);
  }
  if (date.day < 1 || date.day > daysIn(date.month, date.year)) fail.outOfRange('day');
  const seconds = daysFromCivil(date.year, date.month, date.day) * 86400n
    + BigInt(time.hour * 3600 + time.minute * 60 + time.second - zone.offset);
  return seconds * 1000000000n + BigInt(time.nanos);
}

defineBuiltin(NAME, {
  fn: ([value]) => {
    const ns = parseRFC3339(operandOf(NAME, 1, value, 'string'));
    if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
    return num(ns);
  },
});

/**
 * civilOf(ns): the UTC civil time {year, month, day, hour, minute, second, nanos, weekday, yday} of the
 * nanoseconds `ns` (a bigint). Weekday is Go's: Sunday is 0. Yday is 1 on January 1.
 */
export function civilOf(ns) {
  const days = floorDiv(ns, DAY_NS);
  let tod = ns - days * DAY_NS;
  const hour = Number(tod / 3600000000000n);
  tod %= 3600000000000n;
  const minute = Number(tod / 60000000000n);
  tod %= 60000000000n;
  const second = Number(tod / 1000000000n);
  const nanos = Number(tod % 1000000000n);

  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const day = Number(doy - (153n * mp + 2n) / 5n + 1n);
  const month = Number(mp < 10n ? mp + 3n : mp - 9n);
  const year = Number(yoe + era * 400n + (month <= 2 ? 1n : 0n));

  const weekday = Number(((days + 4n) % 7n + 7n) % 7n);
  const yday = Number(days - daysFromCivil(year, 1, 1) + 1n);
  return { year, month, day, hour, minute, second, nanos, weekday, yday };
}
