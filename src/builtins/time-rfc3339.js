// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// OPA's builtin is Go's time.Parse(time.RFC3339Nano, s) followed by a check that the instant fits in an int64 of
// nanoseconds, so this module reproduces Go's generic layout parser for "2006-01-02T15:04:05.999999999Z07:00"
// exactly, including the places where it is laxer than RFC 3339: the hour may be one digit, the fractional second
// may start with a comma and may carry more than nine digits (the rest are truncated), and a zone offset of
// +24:00 or +00:60 is accepted (only an offset hour over 24 or minute over 60 is a range error). Everything else
// is strict: a four-digit year, two-digit month, day, minute and second, a literal "T", and "Z" or a signed
// hh:mm offset. A range error (month, hour, minute, second, time zone offset hour/minute) is raised as soon as
// its field is read, before later syntax is looked at; the day of the month is validated last, after any extra
// text. Failures are Go's ParseError text under the builtin's name, as eval_builtin_error (undefined in
// non-strict evaluation): `parsing time "<s>" as "2006-01-02T15:04:05.999999999Z07:00": cannot parse "<rest>" as
// "<elem>"`, `parsing time "<s>": <field> out of range`, or `parsing time "<s>": extra text: "<rest>"`, with
// Go's time quote (a non-ASCII or control character as \xNN per UTF-8 byte, " and \ escaped). An instant outside
// the int64 nanosecond range (1677-09-21T00:12:43.145224192Z to 2262-04-11T23:47:16.854775807Z) is
// "time outside of valid range".
//
// civilOf(ns) is the inverse conversion for the sibling time leaves: the UTC civil time of the nanoseconds `ns`
// (a bigint) in the proleptic Gregorian calendar.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05.999999999Z07:00';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const NS_PER_SECOND = 1000000000n;
const SECONDS_PER_DAY = 86400n;

const isDigit = (c) => c >= '0' && c <= '9';
const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const daysIn = (month, year) => (month === 2 && isLeap(year) ? 29 : DAYS_IN_MONTH[month - 1]);

/** Go time's quote(): printable ASCII as itself (" and \ escaped), anything else as \xNN per UTF-8 byte. */
function quoteTime(s) {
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

const cannotParse = (value, rest, elem) =>
  builtinError(
    NAME,
    `parsing time ${quoteTime(value)} as ${quoteTime(LAYOUT)}: cannot parse ${quoteTime(rest)} as ${quoteTime(elem)}`,
  );
const rangeError = (value, field) => builtinError(NAME, `parsing time ${quoteTime(value)}: ${field} out of range`);

/** Days from 1970-01-01 to year-month-day in the proleptic Gregorian calendar (Howard Hinnant's algorithm). */
function daysFromCivil(year, month, day) {
  const y = month <= 2 ? year - 1 : year;
  const era = Math.floor(y / 400);
  const yoe = y - era * 400;
  const mp = month > 2 ? month - 3 : month + 9;
  const doy = Math.floor((153 * mp + 2) / 5) + day - 1;
  const doe = yoe * 365 + Math.floor(yoe / 4) - Math.floor(yoe / 100) + doy;
  return era * 146097 + doe - 719468;
}

/** The civil date of `days` days after 1970-01-01, as [year, month, day] (Hinnant's inverse, over bigints). */
function civilFromDays(days) {
  const z = days + 719468n;
  const era = (z >= 0n ? z : z - 146096n) / 146097n;
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const day = doy - (153n * mp + 2n) / 5n + 1n;
  const month = mp < 10n ? mp + 3n : mp - 9n;
  const year = yoe + era * 400n + (month <= 2n ? 1n : 0n);
  return [year, month, day];
}

const floorDiv = (a, b) => (a >= 0n || a % b === 0n ? a / b : a / b - 1n);

/**
 * civilOf(ns): the UTC civil time of the nanoseconds `ns` (a bigint) since the epoch, as
 * {year, month, day, hour, minute, second, nanos, weekday, yday} of plain numbers. `nanos` is the nanosecond
 * within the second (0 to 999999999), `weekday` is Go's Weekday (0 for Sunday to 6 for Saturday) and `yday` is
 * Go's YearDay (1 for January 1). The calendar is proleptic Gregorian, so it holds for every int64 `ns` and
 * beyond.
 */
export function civilOf(ns) {
  const total = typeof ns === 'bigint' ? ns : BigInt(ns);
  const seconds = floorDiv(total, NS_PER_SECOND);
  const nanos = total - seconds * NS_PER_SECOND;
  const days = floorDiv(seconds, SECONDS_PER_DAY);
  const daySeconds = seconds - days * SECONDS_PER_DAY;
  const [year, month, day] = civilFromDays(days);
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(daySeconds / 3600n),
    minute: Number((daySeconds % 3600n) / 60n),
    second: Number(daySeconds % 60n),
    nanos: Number(nanos),
    weekday: Number((((days + 4n) % 7n) + 7n) % 7n),
    yday: Number(days - BigInt(daysFromCivil(Number(year), 1, 1))) + 1,
  };
}

/** Go's time.Parse(RFC3339Nano, value) as nanoseconds since the epoch (a bigint), or throws its ParseError. */
function parseRFC3339Nano(value) {
  let pos = 0;
  const rest = () => value.slice(pos);

  const literal = (ch) => {
    if (value[pos] !== ch) throw cannotParse(value, rest(), ch);
    pos += 1;
  };
  // A two-digit field ("01", "02", "04", "05"); `range` names its range error when the value reaches `limit`
  // (or, for the month, when it is 0), checked as soon as the field is read, as Go does.
  const fixed2 = (elem, range, limit) => {
    if (!isDigit(value[pos]) || !isDigit(value[pos + 1])) throw cannotParse(value, rest(), elem);
    const n = Number(value.slice(pos, pos + 2));
    pos += 2;
    if (range !== null && (n >= limit || (range === 'month' && n === 0))) throw rangeError(value, range);
    return n;
  };

  if (value.length < 4 || ![0, 1, 2, 3].every((i) => isDigit(value[i]))) throw cannotParse(value, value, '2006');
  const year = Number(value.slice(0, 4));
  pos = 4;
  literal('-');
  const month = fixed2('01', 'month', 13);
  literal('-');
  const day = fixed2('02', null, 0);
  literal('T');

  // The hour ("15") is Go's getnum unfixed: one digit when the next character is not a digit, else two.
  if (!isDigit(value[pos])) throw cannotParse(value, rest(), '15');
  const hourDigits = isDigit(value[pos + 1]) ? 2 : 1;
  const hour = Number(value.slice(pos, pos + hourDigits));
  pos += hourDigits;
  if (hour >= 24) throw rangeError(value, 'hour');
  literal(':');
  const minute = fixed2('04', 'minute', 60);
  literal(':');
  const second = fixed2('05', 'second', 60);

  let nanos = 0;
  if ((value[pos] === '.' || value[pos] === ',') && isDigit(value[pos + 1])) {
    let end = pos + 1;
    while (isDigit(value[end])) end += 1;
    nanos = Number(value.slice(pos + 1, end).slice(0, 9).padEnd(9, '0'));
    pos = end;
  }

  let offsetSeconds = 0;
  if (value[pos] === 'Z') {
    pos += 1;
  } else {
    const hold = rest();
    if (hold.length < 6 || hold[3] !== ':') throw cannotParse(value, hold, 'Z07:00');
    const twoDigits = (at) => (isDigit(hold[at]) && isDigit(hold[at + 1]) ? Number(hold.slice(at, at + 2)) : null);
    const offsetHour = twoDigits(1);
    const offsetMinute = offsetHour === null ? null : twoDigits(4);
    // Go's range test is > rather than >= (offsets of 24 hours and 60 minutes are written), the minute's error
    // overwrites the hour's, and either range error beats a bad sign or a non-digit.
    let range = null;
    if (offsetHour !== null && offsetHour > 24) range = 'time zone offset hour';
    if (offsetMinute !== null && offsetMinute > 60) range = 'time zone offset minute';
    if (range !== null) throw rangeError(value, range);
    if ((hold[0] !== '+' && hold[0] !== '-') || offsetHour === null || offsetMinute === null) {
      throw cannotParse(value, hold, 'Z07:00');
    }
    offsetSeconds = (hold[0] === '-' ? -1 : 1) * (offsetHour * 60 + offsetMinute) * 60;
    pos += 6;
  }

  if (pos < value.length) {
    throw builtinError(NAME, `parsing time ${quoteTime(value)}: extra text: ${quoteTime(rest())}`);
  }
  if (day < 1 || day > daysIn(month, year)) throw rangeError(value, 'day');

  const seconds =
    BigInt(daysFromCivil(year, month, day)) * SECONDS_PER_DAY +
    BigInt(hour * 3600 + minute * 60 + second - offsetSeconds);
  return seconds * NS_PER_SECOND + BigInt(nanos);
}

function parseRFC3339Ns([a]) {
  const text = operandOf(NAME, 1, a, 'string');
  const ns = parseRFC3339Nano(text);
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
  return num(ns);
}

defineBuiltin(NAME, { fn: parseRFC3339Ns });
