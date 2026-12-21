// L091-time-layout: time.parse_ns and time.format with Go's reference layouts, in UTC. Its row is in DESIGN.md
// "Leaves".
//
// OPA's builtinTimeParseNanos and builtinFormat (topdown/time.go). parse_ns(layout, value): a layout that is one of
// Go's constant names (ANSIC, UnixDate, RubyDate, RFC822, RFC822Z, RFC850, RFC1123, RFC1123Z, RFC3339, RFC3339Nano)
// stands for that constant; the value is read by Go's time.Parse (time-layout/parse.js) and the instant checked
// against the int64 nanosecond range (`time outside of valid range`). format(x): x is a number of nanoseconds or
// `[ns, tz]` or `[ns, tz, layout]` (time-layout/operand.js timeOperand); the layout defaults to RFC3339Nano, a constant
// name is replaced by its constant, anything else is a reference layout, and the civil time in the zone is written
// by Go's Time.Format (time-layout/format.js). The calendar, zones, layouts and parser under time-layout/ are this
// leaf's own copies of L090's, so it loads whichever time-rfc3339 module landed before it.

import { operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { NS_PER_SEC, floorDiv } from './time-layout/calendar.js';
import { NAMED_LAYOUTS, layoutOf } from './time-layout/layout.js';
import { abbreviationAt } from './time-layout/zone.js';
import { civilIn, parsedNanos, safeUnixNano, timeOperand } from './time-layout/operand.js';
import { formatTime } from './time-layout/format.js';

const PARSE = 'time.parse_ns';
const FORMAT = 'time.format';

defineBuiltin(PARSE, {
  fn: ([layout, value]) => {
    const l = operandOf(PARSE, 1, layout, 'string');
    const v = operandOf(PARSE, 2, value, 'string');
    return safeUnixNano(PARSE, parsedNanos(PARSE, layoutOf(l), v));
  },
});

defineBuiltin(FORMAT, {
  fn: ([v]) => {
    const { ns, zone, layout } = timeOperand(FORMAT, v);
    const t = civilIn(zone, ns);
    const abbreviation = abbreviationAt(zone, floorDiv(ns, NS_PER_SEC));
    return formatTime(layout === '' ? NAMED_LAYOUTS.RFC3339Nano : layoutOf(layout), { ...t, abbreviation });
  },
});
