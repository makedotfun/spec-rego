// L092-time-parts: time.date, time.clock, time.weekday. Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/time.go (builtinDate, builtinClock, builtinWeekday, tzTime): operand 1 is
// a nanosecond number or [ns, tz, layout]; the instant is read in its Go time.Location. The
// design fixes these builtins to UTC (a supplied zone is only "" or "UTC"), so the civil time
// comes from L090-time-rfc3339's civilOf. timestamp too big is tzTime's Int64-not-exact error.

import { RegoNumber, decimalOf, num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isString } from '../core/value.js';
import { civilOf } from './time-rfc3339.js';

export { civilOf };

const MIN_NS = -(1n << 63n);
const MAX_NS = (1n << 63n) - 1n;
const TZ_OPERAND = 'either number (ns) or [number (ns), string (tz)]';

// big.Float (default 64-bit precision) hits Int64 Exact for exactly the integers in int64 range.
function exactInt64(nVal) {
  const d = decimalOf(nVal);
  if (d.sign === 0) return 0n;
  const zeros = d.exp - BigInt(d.digits.length);
  if (zeros < 0n || d.exp > 19n) return null;
  const mag = BigInt(d.digits) * 10n ** zeros;
  const v = d.sign < 0 ? -mag : mag;
  return v < MIN_NS || v > MAX_NS ? null : v;
}

function resolveTimezone(tz, name) {
  if (tz === '' || tz === 'UTC') return;
  if (tz.includes('..') || tz.startsWith('/') || tz.startsWith('\\')) {
    throw builtinError(name, 'time: invalid location name');
  }
  throw builtinError(name, `unknown time zone ${tz}`);
}

function parseNs(value, name) {
  if (Array.isArray(value)) {
    if (value.length === 0) throw operandTypeError(name, 1, value, TZ_OPERAND);
    const nVal = value[0];
    if (!(nVal instanceof RegoNumber)) throw operandTypeError(name, 1, nVal, 'number');
    return nVal;
  }
  if (!isNumber(value)) throw operandTypeError(name, 1, value, TZ_OPERAND);
  return value;
}

/** parseInstant(value, name): the nanosecond bigint from tzTime's operand, or throws its Rego error. */
export function parseInstant(value, name) {
  if (!isArray(value) && !(value instanceof RegoNumber)) {
    throw operandTypeError(name, 1, value, TZ_OPERAND);
  }
  const nVal = parseNs(value, name);
  let tz = '';
  if (isArray(value) && value.length > 1) {
    if (!isString(value[1])) throw operandTypeError(name, 1, value[1], 'string');
    tz = value[1];
  }
  resolveTimezone(tz, name);
  if (isArray(value) && value.length > 2 && !isString(value[2])) {
    throw operandTypeError(name, 1, value[2], 'string');
  }
  const ns = exactInt64(nVal);
  if (ns === null) throw builtinError(name, 'timestamp too big');
  return ns;
}

defineBuiltin('time.date', {
  fn: ([value]) => {
    const p = civilOf(parseInstant(value, 'time.date'));
    return arrayOf([num(p.year), num(p.month), num(p.day)]);
  },
});

defineBuiltin('time.clock', {
  fn: ([value]) => {
    const p = civilOf(parseInstant(value, 'time.clock'));
    return arrayOf([num(p.hour), num(p.minute), num(p.second)]);
  },
});

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

defineBuiltin('time.weekday', {
  fn: ([value]) => {
    const p = civilOf(parseInstant(value, 'time.weekday'));
    return WEEKDAYS[p.weekday];
  },
});
