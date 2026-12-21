// L092-time-parts: time.date, time.clock, time.weekday. Its row is in DESIGN.md "Leaves".
//
// Each takes a time operand: nanoseconds since the epoch as a number, or [nanoseconds, time zone]. This
// design's cases pass a time zone only as "" or "UTC" (DESIGN.md "Out of scope"), and both mean UTC, so the
// answer is the proleptic Gregorian civil time in UTC that L090's civilOf gives: date is [year, month, day],
// clock is [hour, minute, second] (the nanoseconds within the second are dropped, as Go's Clock drops them),
// weekday is Go's Weekday name, Sunday first. A zone other than "" or "UTC" is refused with Go's
// time.LoadLocation message, `unknown time zone <name>`, rather than answered from a zone database this
// design does not carry. The nanoseconds must be an integer in int64: a fraction or a magnitude past either
// end is OPA's eval_builtin_error `timestamp too big` (its Number.Int64 check failing), never a rounding.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isString } from '../core/value.js';
import { civilOf } from './time-rfc3339.js';

const MIN_NS = -9223372036854775808n;
const MAX_NS = 9223372036854775807n;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

// The int64 nanoseconds of a number already known to be a Rego number, or `timestamp too big`.
function nsOf(name, value) {
  if (!isInteger(value)) throw builtinError(name, 'timestamp too big');
  const ns = toBigInt(value);
  if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError(name, 'timestamp too big');
  return ns;
}

/**
 * The nanoseconds of the time operand `value` at operand `pos` of builtin `name`: a number, or
 * [number, ""] / [number, "UTC"]. Shared with L093-time-arith (the G04-calendar group), whose time.diff
 * takes two of these and whose time.add_date takes the plain-number form.
 */
export function timestampOf(name, pos, value) {
  if (isNumber(value)) return nsOf(name, value);
  if (!isArray(value)) throw operandTypeError(name, pos, value, 'number', 'array');
  if (value.length !== 2) {
    throw operandError(name, pos, `must be array of length 2 but got array of length ${value.length}`);
  }
  const [ns, tz] = value;
  if (!isNumber(ns)) throw operandTypeError(name, pos, ns, 'number');
  const out = nsOf(name, ns);
  if (!isString(tz)) throw operandTypeError(name, pos, tz, 'string');
  if (tz !== '' && tz !== 'UTC') throw builtinError(name, `unknown time zone ${tz}`);
  return out;
}

const civil = (name, value) => civilOf(timestampOf(name, 1, value));
const parts = (xs) => arrayOf(xs.map((x) => num(x)));

defineBuiltin('time.date', {
  fn: ([v]) => {
    const c = civil('time.date', v);
    return parts([c.year, c.month, c.day]);
  },
});

defineBuiltin('time.clock', {
  fn: ([v]) => {
    const c = civil('time.clock', v);
    return parts([c.hour, c.minute, c.second]);
  },
});

defineBuiltin('time.weekday', {
  fn: ([v]) => WEEKDAYS[civil('time.weekday', v).weekday],
});
