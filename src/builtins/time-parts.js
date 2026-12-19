// L092-time-parts: time.date, time.clock, time.weekday.
// OPA's UTC civil-calendar builtins (topdown/time.go): convert int64 nanosecond timestamps
// (or [ns, tz] with "" / "UTC") to [year, month, day], [hour, minute, second], or weekday name.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isString } from '../core/value.js';

const MIN_INT64 = -9223372036854775808n;
const MAX_INT64 = 9223372036854775807n;
const DAY_NS = 86400000000000n;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function floorDiv(a, b) {
  const q = a / b;
  return a % b < 0n ? q - 1n : q;
}

function parseTimeArg(name, raw) {
  let nsRaw = raw;
  if (isArray(raw)) {
    if (raw.length !== 2) throw operandError(name, 1, 'must be a number or [ns, tz] array');
    nsRaw = raw[0];
    if (!isString(raw[1])) throw operandError(name, 1, 'timezone must be a string');
    if (raw[1] !== '' && raw[1] !== 'UTC' && raw[1] !== 'Local') {
      throw builtinError(name, `unknown time zone ${raw[1]}`);
    }
  } else if (!isNumber(raw)) {
    operandOf(name, 1, raw, 'number', 'array');
  }
  if (!isNumber(nsRaw)) throw operandError(name, 1, 'timestamp must be a number');
  if (!isInteger(nsRaw)) throw operandError(name, 1, 'must be integer number but got floating-point number');
  const ns = toBigInt(nsRaw);
  if (ns < MIN_INT64 || ns > MAX_INT64) throw builtinError(name, 'timestamp too big');
  return ns;
}

function civilFromNs(ns) {
  const days = floorDiv(ns, DAY_NS);
  const remNs = ns - days * DAY_NS;
  const totalSecs = remNs / 1000000000n;
  const hour = Number(totalSecs / 3600n);
  const minute = Number((totalSecs % 3600n) / 60n);
  const second = Number(totalSecs % 60n);
  const z = days + 719468n;
  const era = floorDiv(z, 146097n);
  const doe = z - era * 146097n;
  const yoe = (doe - doe / 1460n + doe / 36524n - doe / 146096n) / 365n;
  const y = yoe + era * 400n;
  const doy = doe - (365n * yoe + yoe / 4n - yoe / 100n);
  const mp = (5n * doy + 2n) / 153n;
  const day = Number(doy - (153n * mp + 2n) / 5n + 1n);
  const month = Number(mp < 10n ? mp + 3n : mp - 9n);
  const year = Number(month <= 2 ? y + 1n : y);
  const weekday = Number((((days + 4n) % 7n) + 7n) % 7n);
  return { year, month, day, hour, minute, second, weekday };
}

function builtinTimeDate([raw]) {
  const c = civilFromNs(parseTimeArg('time.date', raw));
  return arrayOf([num(c.year), num(c.month), num(c.day)]);
}

function builtinTimeClock([raw]) {
  const c = civilFromNs(parseTimeArg('time.clock', raw));
  return arrayOf([num(c.hour), num(c.minute), num(c.second)]);
}

function builtinTimeWeekday([raw]) {
  const c = civilFromNs(parseTimeArg('time.weekday', raw));
  return WEEKDAYS[c.weekday];
}

defineBuiltin('time.date', { fn: builtinTimeDate });
defineBuiltin('time.clock', { fn: builtinTimeClock });
defineBuiltin('time.weekday', { fn: builtinTimeWeekday });
