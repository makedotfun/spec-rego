// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC.
// Their row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/time.go (builtinTimeParseNanos, builtinFormat, toSafeUnixNano, tzTime):
// acceptedTimeFormats maps the named constants, parse_ns parses with Go's time.Parse, format
// formats a nanosecond timestamp in UTC with Go's reference layout (default RFC3339Nano), and
// parse_ns rejects instants outside the int64 nanosecond range.

import { RegoNumber, isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { formatLayout } from './time-layout/format.js';
import { LAYOUTS } from './time-layout/layout.js';
import { parseLayout } from './time-layout/parse.js';

const MIN_NS = -(1n << 63n);
const MAX_NS = (1n << 63n) - 1n;
const DEFAULT_LAYOUT = LAYOUTS.RFC3339Nano;

function timestampOf(value, name) {
  let numberValue;
  let layout = '';
  if (Array.isArray(value)) {
    if (value.length === 0) {
      throw operandTypeError(name, 1, value, 'either number (ns) or [number (ns), string (tz)]');
    }
    if (!(value[0] instanceof RegoNumber)) throw operandTypeError(name, 1, value[0], 'number');
    numberValue = value[0];
    if (value.length > 1 && !isString(value[1])) throw operandTypeError(name, 1, value[1], 'string');
    if (value.length > 2) {
      if (!isString(value[2])) throw operandTypeError(name, 1, value[2], 'string');
      layout = value[2];
    }
  } else if (value instanceof RegoNumber) numberValue = value;
  else throw operandTypeError(name, 1, value, 'either number (ns) or [number (ns), string (tz)]');
  if (!isInteger(numberValue)) throw builtinError(name, 'timestamp too big');
  const ns = toBigInt(numberValue);
  if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError(name, 'timestamp too big');
  return { ns, layout };
}

defineBuiltin('time.parse_ns', {
  fn: ([layout, value]) => {
    const name = 'time.parse_ns';
    if (!isString(layout)) throw operandTypeError(name, 1, layout, 'string');
    if (!isString(value)) throw operandTypeError(name, 2, value, 'string');
    const converted = LAYOUTS[layout] ?? layout;
    const r = parseLayout(converted, value);
    if (r.error !== undefined) throw builtinError(name, r.error);
    if (r.ns < MIN_NS || r.ns > MAX_NS) throw builtinError(name, 'time outside of valid range');
    return num(r.ns.toString());
  },
});

defineBuiltin('time.format', {
  fn: ([value]) => {
    const name = 'time.format';
    const { ns, layout } = timestampOf(value, name);
    let chosen = layout;
    if (chosen === '') chosen = DEFAULT_LAYOUT;
    else if (LAYOUTS[chosen] !== undefined) chosen = LAYOUTS[chosen];
    return formatLayout(ns, chosen);
  },
});
