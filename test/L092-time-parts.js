// L092-time-parts: time.date, time.clock, time.weekday (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's, in UTC: this design's cases pass a time zone only as "" or "UTC".

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('epoch, before it, and the int64 ends', () => {
  assert.deepEqual(
    bound('x := [time.date(0), time.clock(0), time.weekday(0), time.date(-1), time.clock(-1), time.weekday(-1)]'),
    [[[1970, 1, 1], [0, 0, 0], 'Thursday', [1969, 12, 31], [23, 59, 59], 'Wednesday']],
  );
  assert.deepEqual(
    bound('x := [time.date(9223372036854775807), time.clock(9223372036854775807),'
      + ' time.date(-9223372036854775808), time.clock(-9223372036854775808)]'),
    [[[2262, 4, 11], [23, 47, 16], [1677, 9, 21], [0, 12, 43]]],
  );
});

test('a known instant, leap day, every weekday, the [ns, tz] form', () => {
  // 2018-02-05T12:00:00Z, a Monday; 2020-02-29T12:00:00Z, a Saturday.
  assert.deepEqual(
    bound('x := [time.date(1517832000000000000), time.clock(1517832000000000000),'
      + ' time.date([1517832000000000000, ""]), time.date([1517832000000000000, "UTC"]),'
      + ' time.date(1582977600000000000), time.weekday(1582977600000000000)]'),
    [[[2018, 2, 5], [12, 0, 0], [2018, 2, 5], [2018, 2, 5], [2020, 2, 29], 'Saturday']],
  );
  const days = [0, 1, 2, 3, 4, 5, 6].map((d) => `time.weekday(${1517832000000000000n + BigInt(d) * 86400000000000n})`);
  assert.deepEqual(
    bound(`x := [${days.join(', ')}]`),
    [['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']],
  );
  // A whole-valued float is an integer count of nanoseconds; the fraction within a second is dropped.
  assert.deepEqual(bound('x := [time.date(1.0), time.clock(1999999999)]'), [[[1970, 1, 1], [0, 0, 1]]]);
});

test('past int64, a fraction, and a zone this design does not carry are refused', () => {
  for (const q of ['x := time.date(9223372036854775808)', 'x := time.clock(-9223372036854775809)',
    'x := time.weekday(1.5)', 'x := time.date([9223372036854775808, "UTC"])']) {
    assert.deepEqual(bound(q), []);
    assert.throws(() => rego({ query: q, strict: true }), /timestamp too big/);
  }
  assert.throws(
    () => rego({ query: 'x := time.date([0, "America/New_York"])', strict: true }),
    /time\.date: unknown time zone America\/New_York/,
  );
});

test('a dynamically wrong operand is an operand type error', () => {
  const strict = (input) => () => rego({ query: 'x := time.date(input.x)', input, strict: true });
  assert.throws(strict('{"x":"hi"}'), /time\.date: operand 1 must be one of \{number, array\} but got string/);
  assert.throws(strict('{"x":[0,1]}'), /time\.date: operand 1 must be string but got number/);
  assert.throws(strict('{"x":["0","UTC"]}'), /time\.date: operand 1 must be number but got string/);
  assert.throws(strict('{"x":[0]}'), /time\.date: operand 1 must be array of length 2 but got array of length 1/);
});
