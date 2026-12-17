// L090-time-rfc3339: time.parse_rfc3339_ns in UTC. Its row is in DESIGN.md "Leaves".
//
// OPA's v1/topdown/time.go (builtinTimeParseRFC3339Nanos, toSafeUnixNano) calls Go's
// time.Parse(time.RFC3339, value); ./time-rfc3339/civil.js ports that parse and its error
// text, an RFC3339 layout "2006-01-02T15:04:05Z07:00" with Go's optional fractional seconds
// after the seconds field and Go's time zone offsets. A result outside the int64 nanosecond
// range (1677-09-21T00:12:43.145224192Z to 2262-04-11T23:47:16.854775807Z) is
// "time outside of valid range". civilOf(ns) is the UTC civil time of a nanosecond bigint.

import { num } from '../core/number.js';
import { builtinError, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { isString } from '../core/value.js';
import { civilFromDays, civilOf, daysFromCivil, parseRFC3339 } from './time-rfc3339/civil.js';

export { civilFromDays, civilOf, daysFromCivil };

defineBuiltin('time.parse_rfc3339_ns', {
  fn: ([value]) => {
    const name = 'time.parse_rfc3339_ns';
    if (!isString(value)) throw operandTypeError(name, 1, value, 'string');
    const r = parseRFC3339(value);
    if (r.error !== undefined) throw builtinError(name, r.error);
    return num(r.ns.toString());
  },
});
