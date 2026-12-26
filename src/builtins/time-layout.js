// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC (DESIGN.md "Leaves"). OPA
// v1.23.0's topdown/time.go: a layout operand naming one of Go's layout constants (RFC822Z, ANSIC, …) stands for
// that layout; time.parse_ns is Go's time.Parse and refuses a time outside an int64 of nanoseconds; time.format
// takes nanoseconds, or [nanoseconds, zone] or [nanoseconds, zone, layout], and formats with RFC3339Nano by default.

import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { num } from '../core/number.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber } from '../core/value.js';
import { format } from './time-layout/format.js';
import { RFC3339_NANO, layoutOf } from './time-layout/layout.js';
import { LayoutParseError, parse } from './time-layout/parse.js';
import { bytesOf, daysBefore, isLeap } from './time-layout/scan.js';
import { timestampOf } from './time-layout/timestamp.js';

const PARSE = 'time.parse_ns';
const FORMAT = 'time.format';
const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;

// The days from 0000-01-01 to January 1 of `year` (0 to 9999; year 0 is a leap year).
const daysToYear = (year) => 365 * year + Math.ceil(year / 4) - Math.ceil(year / 100) + Math.ceil(year / 400);
const EPOCH_DAYS = daysToYear(1970);

// Nanoseconds since the epoch of a civil time in UTC, less `offset` seconds east of UTC.
function nanosOf({ year, month, day, hour, minute, second, nanos }, offset) {
  const yday = daysBefore(month) + (month > 2 && isLeap(year) ? 1 : 0) + day - 1;
  const days = daysToYear(year) - EPOCH_DAYS + yday;
  const seconds = BigInt(days) * 86400n + BigInt(hour * 3600 + minute * 60 + second - offset);
  return seconds * 1000000000n + BigInt(nanos);
}

defineBuiltin(PARSE, {
  fn: ([a, b]) => {
    const layout = operandOf(PARSE, 1, a, 'string');
    const value = operandOf(PARSE, 2, b, 'string');
    let parsed;
    try {
      parsed = parse(bytesOf(layoutOf(layout)), bytesOf(value));
    } catch (error) {
      if (error instanceof LayoutParseError) throw builtinError(PARSE, error.message);
      throw error;
    }
    const ns = nanosOf(parsed.time, parsed.offset);
    if (ns < MIN_NS || ns > MAX_NS) throw builtinError(PARSE, 'time outside of valid range');
    return num(ns);
  },
});

const EXPECTED = 'either number (ns) or [number (ns), string (tz)]';

// Go's time.LoadLocation, short of a zone database: UTC (also "" and "Local", local time being UTC) or a failure.
function checkZone(zone) {
  if (zone === '' || zone === 'UTC' || zone === 'Local') return;
  if (zone.includes('..') || zone[0] === '/' || zone[0] === '\\') {
    throw builtinError(FORMAT, 'time: invalid location name');
  }
  throw builtinError(FORMAT, `unknown time zone ${zone}`);
}

// OPA's tzTime: [the nanoseconds, the layout operand ('' for none)].
function timeOperand(x) {
  let n = x;
  let layout = '';
  if (isArray(x)) {
    if (x.length === 0) throw operandTypeError(FORMAT, 1, x, EXPECTED);
    n = operandOf(FORMAT, 1, x[0], 'number');
    if (x.length > 1) checkZone(operandOf(FORMAT, 1, x[1], 'string'));
    if (x.length > 2) layout = operandOf(FORMAT, 1, x[2], 'string');
  } else if (!isNumber(x)) throw operandTypeError(FORMAT, 1, x, EXPECTED);
  const ns = timestampOf(n);
  if (ns === null) throw builtinError(FORMAT, 'timestamp too big');
  return [ns, layout];
}

defineBuiltin(FORMAT, {
  fn: ([x]) => {
    const [ns, layout] = timeOperand(x);
    return format(ns, layout === '' ? RFC3339_NANO : layoutOf(layout));
  },
});
