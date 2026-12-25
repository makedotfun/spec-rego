// L092-time-parts: time.date, time.clock and time.weekday, as OPA's topdown/time.go answers them: the time is a
// number of nanoseconds since the Unix epoch, or an array [ns, tz] or [ns, tz, layout] (tzTime). The number is read
// as Go's big.Float reads its text (a 64-bit mantissa, rounded to nearest even) and must then be an int64 exactly, else
// "timestamp too big". The zone is "" or "UTC" (this program's scope: "Local" is UTC as in OPA's image; any other name
// is refused as Go's time.LoadLocation refuses an unknown one). The parts are those of the UTC civil time (civilTime, below).
//
// G04-calendar's other leaf (L093-time-arith) reads its times through instantOf and its calendar through civilTime and
// epochDay, exported here.

import { decimalOf, num } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber } from '../core/value.js';

const INT64_MIN = -(2n ** 63n);
const INT64_MAX = 2n ** 63n - 1n;
const EXPECTED = 'either number (ns) or [number (ns), string (tz)]';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const UNIX_DAY = 719162n; // days from 0001-01-01 to 1970-01-01
const BEFORE_MONTH = [0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334];
const NS_DAY = 86400000000000n;
const NS_SECOND = 1000000000n;

export const floorDiv = (a, b) => (a >= 0n ? a / b : -((-a + b - 1n) / b));
export const leap = (y) => y % 4n === 0n && (y % 100n !== 0n || y % 400n === 0n);


// The int64 that Go's big.Float holds after reading `n`'s text at 64 bits of mantissa, when that Float is one (its
// Int64() is Exact); else null. The text's value is |v| = p / q exactly.
function exactInt64(n) {
  const { sign, digits, exp } = decimalOf(n);
  if (sign === 0) return 0n;
  if (exp < 0n || exp > 20n) return null; // below 0.1, or at least 10^20: never an int64
  const len = BigInt(digits.length);
  const p = BigInt(digits) * 10n ** (exp > len ? exp - len : 0n);
  const q = 10n ** (len > exp ? len - exp : 0n);
  let s = 0n;
  while (p << s < q << 63n) s += 1n;
  const scaled = p << s;
  let mantissa = scaled / q;
  const twice = (scaled % q) * 2n;
  if (twice > q || (twice === q && (mantissa & 1n) === 1n)) mantissa += 1n;
  if (mantissa % (1n << s) !== 0n) return null;
  const v = BigInt(sign) * (mantissa >> s);
  return v < INT64_MIN || v > INT64_MAX ? null : v;
}

// Go's time.LoadLocation for a zone name, within this program's scope: UTC or nothing.
function checkZone(name, zone) {
  if (zone === '' || zone === 'UTC' || zone === 'Local') return;
  if (zone.includes('..') || zone[0] === '/' || zone[0] === '\\') throw builtinError(name, 'time: invalid location name');
  throw builtinError(name, `unknown time zone ${zone}`);
}

/**
 * The time operand `value` of the builtin `name` (OPA's tzTime): {ns (a bigint), layout (the third element of an
 * array, or '')}. Throws OPA's errors, every one naming operand 1.
 */
export function instantOf(name, value) {
  let n = value;
  let layout = '';
  if (isArray(value)) {
    if (value.length === 0) throw operandTypeError(name, 1, value, EXPECTED);
    n = operandOf(name, 1, value[0], 'number');
    if (value.length > 1) checkZone(name, operandOf(name, 1, value[1], 'string'));
    if (value.length > 2) layout = operandOf(name, 1, value[2], 'string');
  } else if (!isNumber(value)) {
    throw operandTypeError(name, 1, value, EXPECTED);
  }
  const ns = exactInt64(n);
  if (ns === null) throw builtinError(name, 'timestamp too big');
  return { ns, layout };
}

// Days since the Unix epoch of day `day` (any bigint, counted from 1) of `month` (1-12) of `year` (a bigint).
export function epochDay(year, month, day) {
  const past = year - 1n;
  const leaps = floorDiv(past, 4n) - floorDiv(past, 100n) + floorDiv(past, 400n);
  const extra = month > 2 && leap(year) ? 1n : 0n;
  return 365n * past + leaps + BigInt(BEFORE_MONTH[month - 1]) + extra + day - 1n - UNIX_DAY;
}

/**
 * The UTC civil time of `ns` nanoseconds since the epoch (a bigint), as Go's time.Time reads it: {year, month (1-12),
 * day, hour, minute, second, nanos, weekday (0 for Sunday)}, all numbers. The year and month are found from epochDay,
 * the one calendar rule this group keeps, so the group needs no other leaf's reading of the calendar.
 */
export function civilTime(ns) {
  const days = floorDiv(ns, NS_DAY);
  const rest = ns - days * NS_DAY;
  let year = 1970n + floorDiv(days * 400n, 146097n);
  while (epochDay(year, 1, 1n) > days) year -= 1n;
  while (epochDay(year + 1n, 1, 1n) <= days) year += 1n;
  let month = 12;
  while (epochDay(year, month, 1n) > days) month -= 1;
  const secs = Number(rest / NS_SECOND);
  return {
    year: Number(year),
    month,
    day: Number(days - epochDay(year, month, 1n)) + 1,
    hour: Math.floor(secs / 3600),
    minute: Math.floor(secs / 60) % 60,
    second: secs % 60,
    nanos: Number(rest % NS_SECOND),
    weekday: Number(((days % 7n) + 11n) % 7n),
  };
}

const civil = ([value], { name }) => civilTime(instantOf(name, value).ns);

defineBuiltin('time.date', {
  fn: (args, bctx) => {
    const c = civil(args, bctx);
    return arrayOf([num(c.year), num(c.month), num(c.day)]);
  },
});

defineBuiltin('time.clock', {
  fn: (args, bctx) => {
    const c = civil(args, bctx);
    return arrayOf([num(c.hour), num(c.minute), num(c.second)]);
  },
});

defineBuiltin('time.weekday', { fn: (args, bctx) => WEEKDAYS[civil(args, bctx).weekday] });
