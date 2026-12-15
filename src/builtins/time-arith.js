// L093-time-arith: time.add_date (Go's normalisation), time.diff. Its row is in DESIGN.md "Leaves".
//
// time.add_date(ns, years, months, days) is Go's time.Time.AddDate in UTC: the year and month counts
// move the civil month (rolling into years), then the day of the month plus the day count overflows
// into neighbouring months exactly as Go's time.Date normalises it -- 2023-01-31 plus one month is
// 2023-03-03, 2024-02-29 plus one year is 2025-03-01, and a day count may run either way across month
// and year ends. The time within the day, nanoseconds included, is kept exactly (big integers
// throughout, so an int64 of nanoseconds never passes through a double). A result outside the int64
// nanosecond range is the eval_builtin_error `time outside of valid range`. Every operand must be an
// integer number that fits in a Go int64 (whole-valued spellings such as 1.0 and 1e3 stand); a
// fractional operand, or one past either int64 bound, is the eval_type_error `operand <pos> must be
// integer number but got floating-point number`, as OPA's integer-operand check words both.
//
// time.diff(a, b) answers [years, months, days, hours, minutes, seconds]: OPA's calendar difference
// of the two instants, each a bare nanosecond count or [nanoseconds, timezone]. The earlier instant
// is subtracted from the later, so every part is non-negative whichever order they are given in, and
// the parts borrow as a calendar does -- seconds from minutes, minutes from hours, hours from days,
// days from the length of the earlier instant's month, months from years. Nanoseconds below a whole
// second take no part: the clock fields alone are compared. DESIGN.md puts time zones other than UTC
// out of scope -- a case passes a zone only as "UTC" or "" (Go's time.LoadLocation reads both as
// UTC) -- so any other zone name is Go's LoadLocation failure, `unknown time zone <name>`, as an
// eval_builtin_error. A timestamp that is fractional or past either int64 bound is likewise the
// eval_builtin_error `timestamp too big` (the same words for too small), and an operand that is
// neither a number nor [number, string] is the operand type error naming its position. Every error
// is undefined in non-strict evaluation and thrown in strict evaluation, as for every builtin.
//
// The calendar is self-contained (the parent leaf L090-time-rfc3339 has not landed): days before a
// year are counted with the proleptic Gregorian leap rule over big integers, which also carries the
// possibly enormous year and month counts of time.add_date to the range check without overflow.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const NS_PER_DAY = 86400000000000n;
const NS_PER_SECOND = 1000000000n;
// Days before each month in a common year, January first.
const BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const MONTH_LENGTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const floorDiv = (a, b) => (a % b === 0n || (a < 0n) === (b < 0n) ? a / b : a / b - 1n);
const leapYear = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const monthLength = (year, month) => MONTH_LENGTH[month - 1] + (month === 2 && leapYear(year) ? 1 : 0);

/** Days from 1970-01-01 to the first of `month` (1-12) in `year` (a bigint), Gregorian throughout. */
function monthStart(year, month) {
  const before = year - 1n;
  const leaps = floorDiv(before, 4n) - floorDiv(before, 100n) + floorDiv(before, 400n) - 477n;
  const extra = month > 2 && leapYear(Number(year % 400n)) ? 1n : 0n;
  return 365n * (year - 1970n) + leaps + BigInt(BEFORE_MONTH[month - 1]) + extra;
}

/** The UTC civil fields of `ns` (an int64 of nanoseconds), with the exact time within its day. */
function civilFields(ns) {
  const days = floorDiv(ns, NS_PER_DAY);
  const within = ns - days * NS_PER_DAY;
  let year = 1970 + Math.trunc(Number(days) / 365);
  while (monthStart(BigInt(year + 1), 1) <= days) year += 1;
  while (monthStart(BigInt(year), 1) > days) year -= 1;
  let rest = Number(days - monthStart(BigInt(year), 1));
  let month = 1;
  while (rest >= monthLength(year, month)) {
    rest -= monthLength(year, month);
    month += 1;
  }
  const seconds = Number(within / NS_PER_SECOND);
  return {
    year,
    month,
    day: rest + 1,
    hour: Math.trunc(seconds / 3600),
    minute: Math.trunc(seconds / 60) % 60,
    second: seconds % 60,
    within,
  };
}

/** Operand `pos` of `name` as an int64 integer, in OPA's integer-operand words for every refusal. */
function integerOperand(name, pos, value) {
  if (!isNumber(value)) throw operandTypeError(name, pos, value, 'number');
  const n = isInteger(value) ? toBigInt(value) : null;
  if (n === null || n < MIN_NS || n > MAX_NS) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return n;
}

function addDate(args) {
  const name = 'time.add_date';
  const [ns, years, months, days] = args.map((value, i) => integerOperand(name, i + 1, value));
  const civil = civilFields(ns);
  const totalMonths = BigInt(civil.year) * 12n + BigInt(civil.month - 1) + years * 12n + months;
  const targetYear = floorDiv(totalMonths, 12n);
  const targetMonth = Number(totalMonths - targetYear * 12n) + 1;
  const resultDays = monthStart(targetYear, targetMonth) + BigInt(civil.day - 1) + days;
  const result = resultDays * NS_PER_DAY + civil.within;
  if (result < MIN_NS || result > MAX_NS) throw builtinError(name, 'time outside of valid range');
  return num(result);
}

/** Operand `pos` of time.diff as int64 nanoseconds, bare or as [nanoseconds, timezone]. */
function instantOperand(pos, value) {
  const name = 'time.diff';
  let stamp = value;
  let zone = null;
  if (isArray(value)) {
    if (value.length !== 2 || !isNumber(value[0]) || typeof value[1] !== 'string') {
      throw operandTypeError(name, pos, value, 'number', 'array');
    }
    [stamp, zone] = value;
  } else if (!isNumber(value)) {
    throw operandTypeError(name, pos, value, 'number', 'array');
  }
  const ns = isInteger(stamp) ? toBigInt(stamp) : null;
  if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError(name, 'timestamp too big');
  if (zone !== null && zone !== '' && zone !== 'UTC') throw builtinError(name, `unknown time zone ${zone}`);
  return ns;
}

function diff([a, b]) {
  let first = instantOperand(1, a);
  let second = instantOperand(2, b);
  if (first > second) [first, second] = [second, first];
  const lo = civilFields(first);
  const hi = civilFields(second);
  const parts = [
    hi.year - lo.year,
    hi.month - lo.month,
    hi.day - lo.day,
    hi.hour - lo.hour,
    hi.minute - lo.minute,
    hi.second - lo.second,
  ];
  const borrows = [[5, 60], [4, 60], [3, 24]];
  for (const [index, size] of borrows) {
    if (parts[index] < 0) {
      parts[index] += size;
      parts[index - 1] -= 1;
    }
  }
  if (parts[2] < 0) {
    parts[2] += monthLength(lo.year, lo.month);
    parts[1] -= 1;
  }
  if (parts[1] < 0) {
    parts[1] += 12;
    parts[0] -= 1;
  }
  return arrayOf(parts.map((n) => num(n)));
}

defineBuiltin('time.add_date', { fn: addDate });
defineBuiltin('time.diff', { fn: diff });
