// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC. Its row is in
// DESIGN.md "Leaves".
//
// time.parse_ns(layout, value) is Go's time.Parse with the layout first resolved through OPA's named layouts
// (ANSIC, UnixDate, RubyDate, RFC822, RFC822Z, RFC850, RFC1123, RFC1123Z, RFC3339, RFC3339Nano, Kitchen,
// Stamp, StampMilli, StampMicro, StampNano); any other layout is used as written. The instant must fit in an
// int64 of nanoseconds, else the eval_builtin_error `time outside of valid range`; a value the layout does not
// parse is Go's ParseError text under the builtin's name. Both are undefined in non-strict evaluation.
//
// time.format(x) renders an instant in UTC: a bare nanosecond count with the RFC3339Nano layout, or
// [nanoseconds, layout], or [nanoseconds, layout, timezone] with the layout resolved as above. DESIGN.md puts
// time zones other than UTC out of scope -- a case passes a zone only as "UTC" or "" (Go's time.LoadLocation
// reads both as UTC) -- so any other zone name is Go's LoadLocation failure, `unknown time zone <name>`. The
// nanoseconds must be an integer in the int64 range (1.0 and 1e9 stand); a fractional count or one past
// either bound is the eval_builtin_error `timestamp too big`, the same words for too small. An operand that is
// neither a number nor [number, string] nor [number, string, string] is the operand type error
// `operand 1 must be one of {number, array} but got <type>`.

import { isInteger, num, toBigInt } from '../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isArray, isNumber } from '../core/value.js';
import { formatLayout } from './time-layout/format.js';
import { parseLayout } from './time-layout/parse.js';

const MIN_NS = -(2n ** 63n);
const MAX_NS = 2n ** 63n - 1n;

const NAMED_LAYOUTS = {
  ANSIC: 'Mon Jan _2 15:04:05 2006',
  UnixDate: 'Mon Jan _2 15:04:05 MST 2006',
  RubyDate: 'Mon Jan 02 15:04:05 -0700 2006',
  RFC822: '02 Jan 06 15:04 MST',
  RFC822Z: '02 Jan 06 15:04 -0700',
  RFC850: 'Monday, 02-Jan-06 15:04:05 MST',
  RFC1123: 'Mon, 02 Jan 2006 15:04:05 MST',
  RFC1123Z: 'Mon, 02 Jan 2006 15:04:05 -0700',
  RFC3339: '2006-01-02T15:04:05Z07:00',
  RFC3339Nano: '2006-01-02T15:04:05.999999999Z07:00',
  Kitchen: '3:04PM',
  Stamp: 'Jan _2 15:04:05',
  StampMilli: 'Jan _2 15:04:05.000',
  StampMicro: 'Jan _2 15:04:05.000000',
  StampNano: 'Jan _2 15:04:05.000000000',
};

const layoutOf = (layout) =>
  Object.hasOwn(NAMED_LAYOUTS, layout) ? NAMED_LAYOUTS[layout] : layout;

function parseNs([a, b]) {
  const layout = operandOf('time.parse_ns', 1, a, 'string');
  const value = operandOf('time.parse_ns', 2, b, 'string');
  let ns;
  try {
    ns = parseLayout(layoutOf(layout), value);
  } catch (e) {
    throw builtinError('time.parse_ns', e.message);
  }
  if (ns < MIN_NS || ns > MAX_NS) throw builtinError('time.parse_ns', 'time outside of valid range');
  return num(ns);
}

function format([value]) {
  let stamp = value;
  let layout = NAMED_LAYOUTS.RFC3339Nano;
  let zone = null;
  if (isArray(value)) {
    const shaped =
      (value.length === 2 || value.length === 3) &&
      isNumber(value[0]) &&
      typeof value[1] === 'string' &&
      (value.length === 2 || typeof value[2] === 'string');
    if (!shaped) throw operandTypeError('time.format', 1, value, 'number', 'array');
    [stamp, layout] = value;
    if (value.length === 3) zone = value[2];
  } else if (!isNumber(value)) {
    throw operandTypeError('time.format', 1, value, 'number', 'array');
  }
  const ns = isInteger(stamp) ? toBigInt(stamp) : null;
  if (ns === null || ns < MIN_NS || ns > MAX_NS) throw builtinError('time.format', 'timestamp too big');
  if (zone !== null && zone !== '' && zone !== 'UTC') {
    throw builtinError('time.format', `unknown time zone ${zone}`);
  }
  return formatLayout(ns, layoutOf(layout));
}

defineBuiltin('time.parse_ns', { fn: parseNs });
defineBuiltin('time.format', { fn: format });
