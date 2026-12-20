// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// OPA's builtinTimeParseRFC3339Nanos reads the operand with Go's time.Parse over the RFC 3339 layout
// "2006-01-02T15:04:05Z07:00" and answers the instant as nanoseconds since the epoch, refusing an instant
// outside the int64 nanosecond range with `time outside of valid range`. Go's layout parser is not a strict
// RFC 3339 reader, and this file follows it rather than the RFC: the year, month, day, minute and second are
// fixed-width digit fields, but the hour may be one or two digits; a fractional second may follow the seconds
// even though the layout has none, introduced by '.' or ',' and truncated (never rounded) to nanoseconds; the
// zone is 'Z' or a signed HH:MM whose hour may be 24 and whose minute may be 60 (only past those is it out of
// range). Month, hour, minute, second and zone ranges are refused where they are read, in that order; the day
// is checked against its month only after the whole text, zone and any extra text included, has been read.
// Every refusal is Go's ParseError wording: `parsing time "<text>" as "<layout>": cannot parse "<rest>" as
// "<element>"` for a field that does not read, `parsing time "<text>": <field> out of range` for a range, and
// `parsing time "<text>": extra text: "<rest>"` for a tail, each quoted as Go's parser quotes (a non-ASCII or
// control character as the \xNN escapes of its UTF-8 bytes). The calendar is the proleptic Gregorian one,
// computed here in exact integer arithmetic: no clock and no zone database is involved, an offset being plain
// seconds subtracted from the civil reading.

import { num } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const NAME = 'time.parse_rfc3339_ns';
const LAYOUT = '2006-01-02T15:04:05Z07:00';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const DAY_NS = 86_400_000_000_000n;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const DAYS_BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];

// The UTF-8 bytes of one code point, for quoting a character the way Go's time parser quotes it.
function utf8Bytes(cp) {
  if (cp < 0x80) return [cp];
  if (cp < 0x800) return [0xc0 | (cp >> 6), 0x80 | (cp & 0x3f)];
  if (cp < 0x10000) return [0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
  return [0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f)];
}

// Go's time.ParseError quoting: '"' and '\\' are backslash-escaped, a character below ' ' or at or above
// U+0080 becomes the \xNN escape of each of its UTF-8 bytes, and everything else stands as itself.
function quote(text) {
  let out = '"';
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp >= 0x80 || cp < 0x20) {
      for (const byte of utf8Bytes(cp)) out += `\\x${byte.toString(16).padStart(2, '0')}`;
    } else if (ch === '"' || ch === '\\') out += `\\${ch}`;
    else out += ch;
  }
  return `${out}"`;
}

// The two shapes of Go ParseError this layout can raise, as this builtin's eval_builtin_error.
function cannotParse(text, pos, element) {
  const rest = text.slice(pos);
  const message = `parsing time ${quote(text)} as ${quote(LAYOUT)}: cannot parse ${quote(rest)} as ${quote(element)}`;
  throw builtinError(NAME, message);
}

function outOfRange(text, field) {
  throw builtinError(NAME, `parsing time ${quote(text)}: ${field} out of range`);
}

const isDigit = (ch) => ch >= '0' && ch <= '9';

// A fixed-width digit field of `width` digits at `pos`, named `element` in its error; its number.
function fixedField(text, pos, width, element) {
  const value = digitsOrNull(text, pos, width);
  if (value === null) cannotParse(text, pos, element);
  return value;
}

// The literal `ch` at `pos`; the position after it.
function literal(text, pos, ch) {
  if (text[pos] !== ch) cannotParse(text, pos, ch);
  return pos + 1;
}

// A field of `width` digits at `pos` as a number, or null when it is not all digits. The zone reads its
// fields this way directly, its range errors outranking a neighbouring field that does not read at all.
function digitsOrNull(text, pos, width) {
  let value = 0;
  for (let i = 0; i < width; i++) {
    if (!isDigit(text[pos + i])) return null;
    value = value * 10 + (text.charCodeAt(pos + i) - 48);
  }
  return value;
}

// The hour at `pos`: one or two digits, as Go's "15" reads. Returns [hour, position after it].
function hourField(text, pos) {
  if (!isDigit(text[pos])) cannotParse(text, pos, '15');
  if (!isDigit(text[pos + 1])) return [text.charCodeAt(pos) - 48, pos + 1];
  return [fixedField(text, pos, 2, '15'), pos + 2];
}

// The fractional second at `pos`, when '.' or ',' and a digit stand there: [nanoseconds, position after the
// maximal run of digits], the digits past the ninth dropped. No fraction is [0, pos].
function fractionField(text, pos) {
  if ((text[pos] !== '.' && text[pos] !== ',') || !isDigit(text[pos + 1])) return [0, pos];
  let end = pos + 1;
  while (isDigit(text[end])) end++;
  const digits = text.slice(pos + 1, Math.min(end, pos + 10)).padEnd(9, '0');
  return [Number(digits), end];
}

// The zone at `pos`: 'Z', or a sign and HH:MM. Returns [offset seconds east of UTC, position after it]. An
// offset hour of 24 and minute of 60 stand; past them the range error is raised even when the other field
// (or the sign) does not read, the minute's range outranking the hour's, as Go's parser orders them.
function zoneField(text, pos) {
  if (text[pos] === 'Z') return [0, pos + 1];
  if (text.length - pos < 6 || text[pos + 3] !== ':') cannotParse(text, pos, 'Z07:00');
  const hour = digitsOrNull(text, pos + 1, 2);
  const minute = hour === null ? null : digitsOrNull(text, pos + 4, 2);
  let range = null;
  if (hour !== null && hour > 24) range = 'time zone offset hour';
  if (minute !== null && minute > 60) range = 'time zone offset minute';
  const sign = text[pos];
  if (range !== null) outOfRange(text, range);
  if (hour === null || minute === null || (sign !== '+' && sign !== '-')) cannotParse(text, pos, 'Z07:00');
  const offset = (hour * 60 + minute) * 60;
  return [sign === '-' ? -offset : offset, pos + 6];
}

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysInMonth = (year, month) => MONTH_DAYS[month - 1] + (month === 2 && isLeap(year) ? 1 : 0);

// Days from 1970-01-01 to a proleptic Gregorian date (negative before it), by the March-based era
// arithmetic: shift the year to start in March so the leap day ends it, then count 400-year eras.
function daysFromCivil(year, month, day) {
  const shifted = month <= 2 ? year - 1 : year;
  const era = Math.floor(shifted / 400);
  const yearOfEra = shifted - era * 400;
  const marchMonth = month > 2 ? month - 3 : month + 9;
  const dayOfYear = Math.floor((153 * marchMonth + 2) / 5) + day - 1;
  const dayOfEra = yearOfEra * 365 + Math.floor(yearOfEra / 4) - Math.floor(yearOfEra / 100) + dayOfYear;
  return era * 146097 + dayOfEra - 719468;
}

// The instant `text` names, as nanoseconds since the epoch (a bigint), or Go's ParseError for it.
function parseRFC3339(text) {
  const year = fixedField(text, 0, 4, '2006');
  let pos = literal(text, 4, '-');
  const month = fixedField(text, pos, 2, '01');
  if (month < 1 || month > 12) outOfRange(text, 'month');
  pos = literal(text, pos + 2, '-');
  const day = fixedField(text, pos, 2, '02');
  pos = literal(text, pos + 2, 'T');
  const [hour, afterHour] = hourField(text, pos);
  if (hour >= 24) outOfRange(text, 'hour');
  pos = literal(text, afterHour, ':');
  const minute = fixedField(text, pos, 2, '04');
  if (minute >= 60) outOfRange(text, 'minute');
  pos = literal(text, pos + 2, ':');
  const second = fixedField(text, pos, 2, '05');
  if (second >= 60) outOfRange(text, 'second');
  const [nanos, afterFraction] = fractionField(text, pos + 2);
  const [offset, end] = zoneField(text, afterFraction);
  if (end < text.length) {
    throw builtinError(NAME, `parsing time ${quote(text)}: extra text: ${quote(text.slice(end))}`);
  }
  if (day < 1 || day > daysInMonth(year, month)) outOfRange(text, 'day');
  const days = BigInt(daysFromCivil(year, month, day));
  const seconds = ((days * 24n + BigInt(hour)) * 60n + BigInt(minute)) * 60n + BigInt(second) - BigInt(offset);
  return seconds * 1_000_000_000n + BigInt(nanos);
}

defineBuiltin(NAME, {
  fn: ([value]) => {
    const text = operandOf(NAME, 1, value, 'string');
    const ns = parseRFC3339(text);
    if (ns < MIN_NS || ns > MAX_NS) throw builtinError(NAME, 'time outside of valid range');
    return num(ns);
  },
});

// Floor division for bigints (the quotient of a negative dividend rounds down, not toward zero).
function floorDiv(a, b) {
  const q = a / b;
  return a % b !== 0n && (a < 0n) !== (b < 0n) ? q - 1n : q;
}

// civilOf(ns): the UTC civil time {year, month, day, hour, minute, second, nanos, weekday, yday} of the
// nanoseconds `ns` (a bigint) since the epoch, on the proleptic Gregorian calendar. Month is 1-12, weekday
// is 0 for Sunday through 6 for Saturday, yday is 1-based, and nanos is the nanosecond within the second.
// It is the inverse of the reading above, by the same March-based era arithmetic run backwards, and holds
// for any ns whose year a JS number names exactly, well past the int64 nanosecond range the builtin answers.
export function civilOf(ns) {
  const days = floorDiv(ns, DAY_NS);
  const withinDay = ns - days * DAY_NS;
  const secondOfDay = withinDay / 1_000_000_000n;
  const shifted = days + 719468n;
  const era = floorDiv(shifted, 146097n);
  const dayOfEra = shifted - era * 146097n;
  const yearOfEra = (dayOfEra - dayOfEra / 1460n + dayOfEra / 36524n - dayOfEra / 146096n) / 365n;
  const dayOfMarchYear = dayOfEra - (365n * yearOfEra + yearOfEra / 4n - yearOfEra / 100n);
  const marchMonth = (5n * dayOfMarchYear + 2n) / 153n;
  const day = dayOfMarchYear - (153n * marchMonth + 2n) / 5n + 1n;
  const month = marchMonth < 10n ? marchMonth + 3n : marchMonth - 9n;
  const year = yearOfEra + era * 400n + (month <= 2n ? 1n : 0n);
  const leapDay = month > 2n && year % 4n === 0n && (year % 100n !== 0n || year % 400n === 0n) ? 1 : 0;
  return {
    year: Number(year),
    month: Number(month),
    day: Number(day),
    hour: Number(secondOfDay / 3600n),
    minute: Number((secondOfDay / 60n) % 60n),
    second: Number(secondOfDay % 60n),
    nanos: Number(withinDay % 1_000_000_000n),
    weekday: Number(((days % 7n) + 11n) % 7n),
    yday: DAYS_BEFORE_MONTH[Number(month) - 1] + Number(day) + leapDay,
  };
}
