// OPA's tzTime reading of a timestamp operand, and the shared guards of the time builtins, as L091 carries them:
// a timestamp is a number of nanoseconds or `[ns, tz]` (`[ns, tz, layout]` for time.format); one that is not an
// int64 is `timestamp too big`; the zone is "" or "UTC" (DESIGN.md "Out of scope": no other zone is ever passed),
// "Local" counts as UTC, and any other name is `unknown time zone <tz>` since Go's tz database is not carried here.
// toSafeUnixNano refuses an instant outside the int64 range as `time outside of valid range`. This leaf keeps its
// own copy of what L090 also carries (calendar, zones, layouts, Go's time.Parse) so that it loads whichever
// time-rfc3339 module landed before it; G04 builds on these files too.

import { num, toBigInt } from '../../core/number.js';
import { builtinError, operandOf, operandTypeError } from '../../core/operands.js';
import { isArray, isNumber } from '../../core/value.js';
import { civilOf, inNanoRange } from './calendar.js';
import { EITHER, parseLayout } from './parse.js';
import { UTC, localNanos, zoneOf } from './zone.js';

// nanosOperand: the number of a timestamp operand as an int64 bigint, or `timestamp too big`.
function nanosOperand(name, value) {
  const ns = toBigInt(operandOf(name, 1, value, 'number'));
  if (ns === null || !inNanoRange(ns)) throw builtinError(name, 'timestamp too big');
  return ns;
}

// zoneOperand: the zone named by a timestamp operand's second element, as Go's LoadLocation finds it.
function zoneOperand(name, value) {
  const tz = operandOf(name, 1, value, 'string');
  if (tz.includes('..') || tz[0] === '/' || tz[0] === '\\') throw builtinError(name, 'time: invalid location name');
  const zone = zoneOf(tz === 'Local' ? 'UTC' : tz);
  if (zone === null) throw builtinError(name, `unknown time zone ${tz}`);
  return zone;
}

/**
 * OPA's tzTime: the timestamp operand `value` of builtin `name`, a number or `[ns, tz, layout]`, as
 * {ns (an int64 bigint), zone, layout ('' when none)}.
 */
export function timeOperand(name, value) {
  if (isNumber(value)) return { ns: nanosOperand(name, value), zone: UTC, layout: '' };
  if (!isArray(value) || value.length === 0) throw operandTypeError(name, 1, value, EITHER);
  const ns = nanosOperand(name, value[0]);
  const zone = value.length > 1 ? zoneOperand(name, value[1]) : UTC;
  const layout = value.length > 2 ? operandOf(name, 1, value[2], 'string') : '';
  return { ns, zone, layout };
}

/** The civil time of the instant `ns` (a bigint) in `zone`: civilOf's fields plus the zone's `offset` in seconds. */
export function civilIn(zone, ns) {
  const local = localNanos(zone, ns);
  return { ...civilOf(local), offset: Number((local - ns) / 1000000000n) };
}

/** OPA's toSafeUnixNano: the number of `ns` (a bigint), or `time outside of valid range`. */
export function safeUnixNano(name, ns) {
  if (!inNanoRange(ns)) throw builtinError(name, 'time outside of valid range');
  return num(ns);
}

/** Go's time.Parse of `value` with `layout` for builtin `name`: the instant's nanoseconds, a failure its error. */
export function parsedNanos(name, layout, value) {
  try {
    return parseLayout(layout, value);
  } catch (e) {
    if (e instanceof Error && !('code' in e)) throw builtinError(name, e.message);
    throw e;
  }
}
