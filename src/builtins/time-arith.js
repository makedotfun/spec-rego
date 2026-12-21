// L093-time-arith: time.add_date (Go's normalisation), time.diff. Its row is in DESIGN.md "Leaves".
//
// add_date(ns, years, months, days) is Go's Time.AddDate in UTC: the counts are added to the civil date and
// the result normalised as Go normalises a civil date, so 31 January plus one month is the normalised
// 31 February, 3 March in a common year, and 29 February plus one year is 1 March. The time of day and
// the nanoseconds within the second stand. The counts must be integer numbers (1.0 is one; 1.5 is the eval_type_error
// `operand <pos> must be integer number but got floating-point number`), and the answer must fit int64
// nanoseconds: past either end (before 1677-09-21T00:12:43.145224192Z, after 2262-04-11T23:47:16.854775807Z)
// it is the eval_builtin_error `time outside of valid range`. The arithmetic is exact BigInt throughout, so
// counts that cancel each other cancel exactly, however large, as long as each count itself fits int64.
//
// diff(a, b) takes two time operands (a number, or [number, ""] / [number, "UTC"], as in L092) and answers
// [years, months, days, hours, minutes, seconds]: the later instant's civil parts minus the earlier's, so
// the order of the operands does not matter, with each negative part borrowed from the next larger one
// (seconds from minutes, and so on; days borrow the length of the earlier instant's month). It is OPA's
// civil subtraction, not an elapsed-time division: nanoseconds within the second take no part, and a month
// is a calendar month of the earlier date, however many days that month has.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isNumber } from '../core/value.js';
import { civilOf } from './time-rfc3339.js';
import { timestampOf } from './time-parts.js';

const ADD = 'time.add_date';
const DIFF = 'time.diff';
const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const DAY_NS = 86400000000000n;

// One of add_date's counts at operand `pos`, as a bigint: an integer number in int64, as Go's int is.
function countOf(pos, value) {
  if (!isNumber(value)) throw operandTypeError(ADD, pos, value, 'number');
  const bad = () => operandError(ADD, pos, 'must be integer number but got floating-point number');
  if (!isInteger(value)) throw bad();
  const n = toBigInt(value);
  if (n === null || n < MIN_NS || n > MAX_NS) throw bad();
  return n;
}

// BigInt division rounding toward negative infinity (the divisor is positive here).
function floorDiv(a, b) {
  const q = a / b;
  return a % b !== 0n && a < 0n ? q - 1n : q;
}

// Days from 1970-01-01 to the civil date y-m-d, all bigints (Hinnant's days_from_civil, as in L090, but
// exact for the years a huge count names, far past the int64-nanosecond range the answer is checked against).
function daysFromCivil(y, m, d) {
  const yy = m <= 2n ? y - 1n : y;
  const era = floorDiv(yy, 400n);
  const yoe = yy - era * 400n;
  const doy = (153n * (m > 2n ? m - 3n : m + 9n) + 2n) / 5n + d - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

function addDate([value, years, months, days]) {
  if (!isNumber(value)) throw operandTypeError(ADD, 1, value, 'number');
  const c = civilOf(timestampOf(ADD, 1, value));
  const totalMonths = BigInt(c.year) * 12n + BigInt(c.month - 1)
    + countOf(2, years) * 12n + countOf(3, months);
  const year = floorDiv(totalMonths, 12n);
  const month = totalMonths - year * 12n + 1n;
  // The normalised date: the first of the normalised month, plus the day of the month and the day count.
  const dayCount = daysFromCivil(year, month, 1n) + BigInt(c.day - 1) + countOf(4, days);
  const withinDay = BigInt((c.hour * 60 + c.minute) * 60 + c.second) * 1000000000n + BigInt(c.nanos);
  const ns = dayCount * DAY_NS + withinDay;
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError(ADD, 'time outside of valid range');
  return num(ns);
}

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
const monthLength = (year, month) => MONTH_DAYS[month - 1]
  + (month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0) ? 1 : 0);

function diff([a, b]) {
  const first = timestampOf(DIFF, 1, a);
  const second = timestampOf(DIFF, 2, b);
  const [earlier, later] = first <= second ? [first, second] : [second, first];
  const from = civilOf(earlier);
  const to = civilOf(later);
  let years = to.year - from.year;
  let months = to.month - from.month;
  let days = to.day - from.day;
  let hours = to.hour - from.hour;
  let minutes = to.minute - from.minute;
  let seconds = to.second - from.second;
  if (seconds < 0) { seconds += 60; minutes -= 1; }
  if (minutes < 0) { minutes += 60; hours -= 1; }
  if (hours < 0) { hours += 24; days -= 1; }
  if (days < 0) { days += monthLength(from.year, from.month); months -= 1; }
  if (months < 0) { months += 12; years -= 1; }
  return arrayOf([years, months, days, hours, minutes, seconds].map((x) => num(x)));
}

defineBuiltin(ADD, { fn: addDate });
defineBuiltin(DIFF, { fn: diff });
