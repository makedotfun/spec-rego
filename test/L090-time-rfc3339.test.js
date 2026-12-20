import assert from 'node:assert/strict';
import test from 'node:test';
import { civilOf } from '../src/builtins/time-rfc3339.js';
import { rego, RegoError } from '../src/index.js';

test('L090-time-rfc3339 parses valid timestamps and boundaries', () => {
  assert.match(rego({ query: 'time.parse_rfc3339_ns("1970-01-01T00:00:00Z")' }), /"value":0/);
  assert.match(
    rego({ query: 'time.parse_rfc3339_ns("1677-09-21T00:12:43.145224192-00:00")' }),
    /"value":-9223372036854775808/,
  );
  assert.match(
    rego({ query: 'time.parse_rfc3339_ns("2262-04-11T23:47:16.854775807-00:00")' }),
    /"value":9223372036854775807/,
  );
  assert.match(
    rego({ query: 'time.parse_rfc3339_ns("2020-02-29T23:59:59,1234567899Z")' }),
    /"value":1583020799123456789/,
  );
});

test('L090-time-rfc3339 rejects out-of-range and malformed strings in strict mode', () => {
  assert.throws(
    () => rego({ query: 'time.parse_rfc3339_ns("1677-09-21T00:12:43.145224191Z")', strict: true }),
    (err) => err instanceof RegoError && err.code === 'eval_builtin_error' && err.message.includes('time outside of valid range'),
  );
  assert.throws(
    () => rego({ query: 'time.parse_rfc3339_ns("2021-02-29T00:00:00Z")', strict: true }),
    (err) => err instanceof RegoError && err.message.includes('day out of range'),
  );
});

test('civilOf converts positive, zero, and negative nanosecond timestamps', () => {
  assert.deepEqual(civilOf(0n), {
    year: 1970, month: 1, day: 1, hour: 0, minute: 0, second: 0, nanos: 0, weekday: 4, yday: 1,
  });
  assert.deepEqual(civilOf(-1n), {
    year: 1969, month: 12, day: 31, hour: 23, minute: 59, second: 59, nanos: 999999999, weekday: 3, yday: 365,
  });
  assert.deepEqual(civilOf(1583020799123456789n), {
    year: 2020, month: 2, day: 29, hour: 23, minute: 59, second: 59, nanos: 123456789, weekday: 6, yday: 60,
  });
});
