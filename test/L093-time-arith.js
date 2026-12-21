// L093-time-arith: time.add_date, time.diff (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// Go's AddDate normalisation in UTC, and OPA's civil-part subtraction for diff.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
// The exact digits of a big integer answer, which JSON.parse would round.
const raw = (query) => rego({ query }).match(/"x":(-?\d+)/)[1];
const ns = (text) => `time.parse_rfc3339_ns("${text}")`;

test('add_date: plain additions, signs, whole-valued float counts', () => {
  assert.equal(raw('x := time.add_date(1585852421593912000, 3, 9, 12)'), '1705257221593912000');
  assert.equal(raw('x := time.add_date(1585852421593912000, -1, -1, -1)'), '1551465221593912000');
  assert.equal(raw('x := time.add_date(0, 1.0, 0, 0)'), '31536000000000000');
  assert.equal(raw('x := time.add_date(0, 0, 0, -1)'), '-86400000000000');
  // Counts that cancel cancel exactly, and the int64 ends stand still under a zero addition.
  assert.equal(raw('x := time.add_date(0, 100000, -1200000, 0)'), '0');
  assert.equal(raw('x := time.add_date(9223372036854775807, 0, 0, 0)'), '9223372036854775807');
  assert.equal(raw('x := time.add_date(-9223372036854775808, 0, 0, 0)'), '-9223372036854775808');
});

test('add_date: month and day overflow normalise like Go', () => {
  // 31 January + 1 month is the normalised 31 February: 3 March in 2023, 2 March in leap 2024.
  assert.equal(raw(`x := time.add_date(${ns('2023-01-31T10:20:30.123456789Z')}, 0, 1, 0)`), '1677838830123456789');
  assert.equal(raw(`x := time.add_date(${ns('2023-01-31T10:20:30.123456789Z')}, 0, 1, 1)`), '1677925230123456789');
  assert.deepEqual(bound(`x := time.date(time.add_date(${ns('2024-01-31T00:00:00Z')}, 0, 1, 0))`), [[2024, 3, 2]]);
  assert.deepEqual(bound(`x := time.date(time.add_date(${ns('2023-05-31T00:00:00Z')}, 0, 1, 0))`), [[2023, 7, 1]]);
  // 29 February a year either way is 1 March; mixed signs normalise the same way.
  assert.equal(raw(`x := time.add_date(${ns('2024-02-29T10:20:30.123456789Z')}, 1, 0, 0)`), '1740824430123456789');
  assert.equal(raw(`x := time.add_date(${ns('2024-02-29T10:20:30.123456789Z')}, -1, 0, 0)`), '1677666030123456789');
  assert.equal(raw(`x := time.add_date(${ns('2023-05-31T10:20:30.123456789Z')}, 1, -3, -45)`), '1705486830123456789');
});

test('add_date: fractional counts and answers past int64 are refused', () => {
  assert.throws(
    () => rego({ query: 'x := time.add_date(0, 1.5, 0, 0)', strict: true }),
    /time\.add_date: operand 2 must be integer number but got floating-point number/,
  );
  assert.throws(
    () => rego({ query: 'x := time.add_date(0, 0, 0, 0.5)', strict: true }),
    /time\.add_date: operand 4 must be integer number but got floating-point number/,
  );
  for (const q of ['x := time.add_date(0, 2262, 1, 1)', 'x := time.add_date(-9223372036854775808, 0, 0, -1)',
    'x := time.add_date(9223372036854775807, 0, 0, 1)', 'x := time.add_date(0, -10000, 0, 0)']) {
    assert.deepEqual(bound(q), []);
    assert.throws(() => rego({ query: q, strict: true }), /time\.add_date: time outside of valid range/);
  }
  assert.throws(
    () => rego({ query: 'x := time.add_date(9223372036854775808, 0, 0, 0)', strict: true }),
    /time\.add_date: timestamp too big/,
  );
});

test('diff: civil parts, operand order, borrows, nanoseconds ignored', () => {
  assert.deepEqual(
    bound('x := [time.diff(0, 0), time.diff(0, 86400000000000), time.diff(1000000000, 0),'
      + ' time.diff([0, "UTC"], [86400000000000, ""]), time.diff(900000000, 1100000000),'
      + ' time.diff(0, 86399999999999)]'),
    [[[0, 0, 0, 0, 0, 0], [0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 1],
      [0, 0, 1, 0, 0, 0], [0, 0, 0, 0, 0, 1], [0, 0, 0, 23, 59, 59]]],
  );
  // Days borrow the earlier month's length: 31 January to 28 February is 28 days, not one month.
  assert.deepEqual(
    bound(`x := time.diff(${ns('2023-01-31T00:00:00Z')}, ${ns('2023-02-28T00:00:00Z')})`),
    [[0, 0, 28, 0, 0, 0]],
  );
  assert.deepEqual(
    bound(`x := time.diff(${ns('2025-02-28T11:59:59Z')}, ${ns('2024-02-29T12:00:00Z')})`),
    [[0, 11, 27, 23, 59, 59]],
  );
  assert.deepEqual(
    bound('x := time.diff(-9223372036854775808, 9223372036854775807)'),
    [[584, 6, 20, 23, 34, 33]],
  );
  assert.throws(
    () => rego({ query: 'x := time.diff(0, 9223372036854775808)', strict: true }),
    /time\.diff: timestamp too big/,
  );
});
