// L091-time-layout: time.parse_ns and time.format (DESIGN.md "Leaves"). Every expected outcome below is OPA
// v1.23.0's own (`opa eval --strict-builtin-errors`, local time UTC).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import '../src/modules.js';
import { rego } from '../src/index.js';

const run = (expr, strict = true) => {
  const out = rego({ query: `x := ${expr}`, strict });
  if (out === '[]') return undefined;
  const m = /"x":(-?[0-9]+)\}/.exec(out);
  return m === null ? JSON.parse(out)[0].bindings.x : m[1];
};
const error = (expr) => {
  try {
    run(expr);
  } catch (e) {
    return [e.code, e.message];
  }
  return null;
};
const parseNs = (layout, value) => run(`time.parse_ns(${JSON.stringify(layout)}, ${JSON.stringify(value)})`);

test("time.parse_ns: Go's layouts, the named ones too, to nanoseconds", () => {
  assert.equal(parseNs('2006-01-02T15:04:05Z07:00', '2017-06-02T19:00:00-07:00'), '1496455200000000000');
  assert.equal(parseNs("01/02 03:04:05PM '06 -0700", "06/02 07:00:00PM '17 -0700"), '1496455200000000000');
  assert.equal(parseNs('RFC822Z', '02 Jun 17 19:00 -0700'), '1496455200000000000');
  assert.equal(parseNs('2006-01-02T15:04:05.000Z07:00', '2024-01-01T00:00:00.123Z'), '1704067200123000000');
  assert.equal(parseNs('2006-002', '2016-060'), '1456704000000000000');
  assert.equal(parseNs('2006-01-02T15:04:05Z07:00', '2262-04-11T23:47:16.854775807-00:00'), '9223372036854775807');
});

test('time.parse_ns: zone names are UTC here, and an offset of -1 second is no offset (Go)', () => {
  assert.equal(parseNs('RFC822', '02 Jun 17 19:00 PST'), '1496430000000000000');
  assert.equal(parseNs('2006-01-02 15:04:05 -07:00:00', '2017-06-02 19:00:00 -00:00:01'), '1496430000000000000');
});

test("time.parse_ns: Go's errors, over bytes", () => {
  const builtin = (message) => ['eval_builtin_error', `time.parse_ns: ${message}`];
  assert.deepEqual(
    error('time.parse_ns("Jan 2 2006", "Jab 2 2017")'),
    builtin('parsing time "Jab 2 2017" as "Jan 2 2006": cannot parse "Jab 2 2017" as "Jan"'),
  );
  assert.deepEqual(
    error('time.parse_ns("2006-01-02 é", "2017-02-28 è")'),
    builtin('parsing time "2017-02-28 \\xc3\\xa8" as "2006-01-02 \\xc3\\xa9": cannot parse "\\xa8" as " \\xc3\\xa9"'),
  );
  assert.deepEqual(error('time.parse_ns("15:04", "19:00")'), builtin('time outside of valid range'));
  assert.equal(run('time.parse_ns("2006-01-02T15:04:05.000Z07:00", "2024-01-01T00:00:00.1Z")', false), undefined);
});

test('time.format: nanoseconds, [ns, zone] or [ns, zone, layout]; RFC3339Nano by default', () => {
  assert.equal(run('time.format(1496455200123456789)'), '2017-06-03T02:00:00.123456789Z');
  assert.equal(run('time.format([0, ""])'), '1970-01-01T00:00:00Z');
  assert.equal(run('time.format([0, "UTC", "RFC822"])'), '01 Jan 70 00:00 UTC');
  assert.equal(
    run('time.format([1496455200123456789, "UTC", "Mon Jan _2 15:04:05.000000 MST 2006 Z07:00 -0700 pm __2 002"])'),
    'Sat Jun  3 02:00:00.123456 UTC 2017 Z +0000 am 154 154',
  );
  assert.equal(run('time.format(1e18)'), '2001-09-09T01:46:40Z');
});

test("time.format: OPA's operand errors", () => {
  const builtin = (message) => ['eval_builtin_error', `time.format: ${message}`];
  assert.deepEqual(error('time.format(1.5)'), builtin('timestamp too big'));
  assert.deepEqual(error('time.format(1582977600 * 10e12)'), builtin('timestamp too big'));
  assert.deepEqual(error('time.format([0, "../x"])'), builtin('time: invalid location name'));
  const rows = rego({ query: 'x := [time.format(t) | t := input.a[_]]', input: '{"a": [0, "bad", []]}' });
  assert.deepEqual(JSON.parse(rows)[0].bindings.x, ['1970-01-01T00:00:00Z']);
  const typed = () => rego({ query: 'x := time.format(input.a)', input: '{"a": "s"}', strict: true });
  const message = 'time.format: operand 1 must be either number (ns) or [number (ns), string (tz)] but got string';
  assert.throws(typed, { code: 'eval_type_error', message });
});
