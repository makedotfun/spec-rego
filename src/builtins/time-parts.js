// L092-time-parts: time.date, time.clock, time.weekday. Its row is in DESIGN.md "Leaves".
//
// Each takes an instant as nanoseconds since the epoch, either bare or as [nanoseconds, timezone], and
// answers a part of its UTC civil time in the proleptic Gregorian calendar: time.date the [year, month, day],
// time.clock the [hour, minute, second] and time.weekday the English weekday name. DESIGN.md puts time
// zones other than UTC out of scope -- a case passes a zone only as "UTC" or "" (Go's time.LoadLocation reads
// both as UTC) -- so any other zone name is Go's LoadLocation failure, `unknown time zone <name>`, as an
// eval_builtin_error under the builtin's name.
//
// The nanoseconds must be an integer number in the int64 range, as OPA reads a timestamp: 1.0 and 1e9 are
// integers and stand, while a fractional value, or one past either int64 bound, is the eval_builtin_error
// `timestamp too big` (the same words for too small), undefined in non-strict evaluation. A bare operand
// that is neither a number nor an array, and an array that is not [number, string], is the operand type
// error: `operand 1 must be one of {number, array} but got <type>`.
//
// The conversion is self-contained (the parent leaf L090-time-rfc3339, whose civilOf this would otherwise
// share, has not landed): floor-divide the nanoseconds into whole days and the time within the day, so a
// negative instant lands on the day it belongs to, then walk whole years and months from 1970. An int64 of
// nanoseconds reaches only from 1677-09-21 to 2262-04-11, so the walk is at most a few hundred years.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;
const NS_PER_DAY = 86400n * 1000000000n;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

const isLeap = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
const daysInYear = (year) => (isLeap(year) ? 366 : 365);
const daysInMonth = (year, month) => (month === 2 && isLeap(year) ? 29 : MONTH_DAYS[month - 1]);

/** The operand of `name` as int64 nanoseconds, refusing every other shape in the header's words. */
function instantOf(name, value) {
  let stamp = value;
  let zone = null;
  if (isArray(value)) {
    if (value.length !== 2 || !isNumber(value[0]) || typeof value[1] !== 'string') {
      throw operandTypeError(name, 1, value, 'number', 'array');
    }
    [stamp, zone] = value;
  } else if (!isNumber(value)) {
    throw operandTypeError(name, 1, value, 'number', 'array');
  }
  const ns = isInteger(stamp) ? toBigInt(stamp) : null;
  if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError(name, 'timestamp too big');
  if (zone !== null && zone !== '' && zone !== 'UTC') {
    throw builtinError(name, `unknown time zone ${zone}`);
  }
  return ns;
}

/** The UTC civil parts of `ns`: whole days since the epoch, and the seconds within that day. */
function partsOf(ns) {
  let days = ns / NS_PER_DAY;
  let within = ns % NS_PER_DAY;
  if (within < 0n) {
    days -= 1n;
    within += NS_PER_DAY;
  }
  const seconds = Number(within / 1000000000n);
  let rest = Number(days);
  let year = 1970;
  while (rest >= daysInYear(year)) {
    rest -= daysInYear(year);
    year += 1;
  }
  while (rest < 0) {
    year -= 1;
    rest += daysInYear(year);
  }
  let month = 1;
  while (rest >= daysInMonth(year, month)) {
    rest -= daysInMonth(year, month);
    month += 1;
  }
  return {
    date: [year, month, rest + 1],
    clock: [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60],
    weekday: WEEKDAYS[Number(((days + 4n) % 7n + 7n) % 7n)], // 1970-01-01 was a Thursday
  };
}

const part = (name, key) => ([value]) => {
  const parts = partsOf(instantOf(name, value));
  return key === 'weekday' ? parts.weekday : arrayOf(parts[key].map((n) => num(n)));
};

defineBuiltin('time.date', { fn: part('time.date', 'date') });
defineBuiltin('time.clock', { fn: part('time.clock', 'clock') });
defineBuiltin('time.weekday', { fn: part('time.weekday', 'weekday') });
