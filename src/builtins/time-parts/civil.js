// The civil calendar the G04 leaves share: nanoseconds since the epoch against the proleptic Gregorian calendar
// in UTC, as OPA's time builtins read them (v1/topdown/time.go, tzTime). A time operand is a number of
// nanoseconds or [nanoseconds, time zone] (a third element, a layout, is type-checked and ignored here); the
// cases pass only "UTC" or "" as the zone, and any other name is refused as Go's LoadLocation refuses it. The
// nanoseconds go through a big.Float of precision 64 and must come out an exact int64, else the error is
// "timestamp too big" -- a fractional count included. Operand errors always name operand 1, even for the second
// operand of time.diff, because OPA's tzTime hard-codes the position.

import { parseFloat } from '../arith/bigfloat.js';
import { decimalOf } from '../../core/number.js';
import { builtinError, operandError, operandOf, operandTypeError } from '../../core/operands.js';
import { isArray, isNumber } from '../../core/value.js';

export const MIN_NS = -(2n ** 63n);
export const MAX_NS = 2n ** 63n - 1n;
const DAY_NS = 86400000000000n;
const EITHER = 'either number (ns) or [number (ns), string (tz)]';

// The exact int64 a number is after OPA's big.Float reading of it, or null.
function int64Of(value) {
  const d = decimalOf(value);
  if (d.sign === 0) return 0n;
  // Far outside the int64 range (or far below one nanosecond) the float reading cannot be exact either.
  if (d.exp > 19n || d.exp < -100n) return null;
  const f = parseFloat(value.text);
  if (f.m === 0n) return null;
  let n;
  if (f.e >= 0) n = f.m << BigInt(f.e);
  else {
    const shift = BigInt(-f.e);
    if ((f.m & ((1n << shift) - 1n)) !== 0n) return null;
    n = f.m >> shift;
  }
  if (f.neg) n = -n;
  return n < MIN_NS || n > MAX_NS ? null : n;
}

/** The nanoseconds (a bigint) a time operand names, in UTC, or OPA's error for it. */
export function timeOperand(name, value) {
  let number = value;
  if (isArray(value)) {
    if (value.length === 0) throw operandTypeError(name, 1, value, EITHER);
    number = operandOf(name, 1, value[0], 'number');
    if (value.length > 1) {
      const tz = operandOf(name, 1, value[1], 'string');
      if (tz !== '' && tz !== 'UTC' && tz !== 'Local') throw builtinError(name, `unknown time zone ${tz}`);
    }
    if (value.length > 2) operandOf(name, 1, value[2], 'string');
  } else if (!isNumber(value)) {
    throw operandTypeError(name, 1, value, EITHER);
  }
  const ns = int64Of(number);
  if (ns === null) throw builtinError(name, 'timestamp too big');
  return ns;
}

/**
 * An integer count operand as OPA's IntOperand reads it: the text as a signed 64-bit integer, a decimal point
 * allowed only with zeros after it and at most nineteen characters after the sign.
 */
export function intOperand(name, pos, value) {
  operandOf(name, pos, value, 'number');
  const m = /^(-?)([0-9]+)(?:\.0+)?$/.exec(value.text);
  const text = value.text.startsWith('-') ? value.text.slice(1) : value.text;
  const n = m === null || text.length > 19 ? null : BigInt(m[1] + m[2]);
  if (n === null || n < MIN_NS || n > MAX_NS) {
    throw operandError(name, pos, 'must be integer number but got floating-point number');
  }
  return n;
}

// Days from the civil date (Howard Hinnant's algorithms, over the proleptic Gregorian calendar): the count of
// days from 1970-01-01 to year-month-day, the month 1..12, all bigints so an add_date count of any size is
// normalised before the range check refuses it.
export function daysFromCivil(year, month, day) {
  const y = month <= 2n ? year - 1n : year;
  const era = y >= 0n ? y / 400n : -((-y + 399n) / 400n);
  const yoe = y - era * 400n;
  const mp = month > 2n ? month - 3n : month + 9n;
  const doy = (153n * mp + 2n) / 5n + day - 1n;
  const doe = yoe * 365n + yoe / 4n - yoe / 100n + doy;
  return era * 146097n + doe - 719468n;
}

/** The civil date {year, month, day} of a day count from 1970-01-01 (a number). */
export function civilFromDays(z) {
  const shifted = z + 719468;
  const era = Math.floor(shifted / 146097);
  const doe = shifted - era * 146097;
  const yoe = Math.floor((doe - Math.floor(doe / 1460) + Math.floor(doe / 36524) - Math.floor(doe / 146096)) / 365);
  const doy = doe - (365 * yoe + Math.floor(yoe / 4) - Math.floor(yoe / 100));
  const mp = Math.floor((5 * doy + 2) / 153);
  const day = doy - Math.floor((153 * mp + 2) / 5) + 1;
  const month = mp < 10 ? mp + 3 : mp - 9;
  return { year: yoe + era * 400 + (month <= 2 ? 1 : 0), month, day };
}

/** The UTC civil time of `ns` nanoseconds: {year, month, day, hour, minute, second, nanos, days}. */
export function civilOf(ns) {
  let days = ns / DAY_NS;
  let rest = ns % DAY_NS;
  if (rest < 0n) {
    days -= 1n;
    rest += DAY_NS;
  }
  const secondOfDay = Number(rest / 1000000000n);
  return {
    ...civilFromDays(Number(days)),
    hour: Math.floor(secondOfDay / 3600),
    minute: Math.floor(secondOfDay / 60) % 60,
    second: secondOfDay % 60,
    nanos: Number(rest % 1000000000n),
    days,
  };
}

/** The nanoseconds of a day count and a time of day, as a bigint. */
export function nsOf(days, hour, minute, second, nanos) {
  return days * DAY_NS + BigInt(((hour * 60 + minute) * 60 + second) * 1000000000 + nanos);
}
