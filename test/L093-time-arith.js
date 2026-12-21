// L093-time-arith: time.add_date, time.diff (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, from
// examples/L093-time-arith.json; the add_date normalisation cases use the nanoseconds of the example's dates
// (2023-01-31, 2024-02-29 and 2023-05-31, each 10:20:30.123456789 UTC) directly, since time.parse_rfc3339_ns
// is L090's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query, strict: true }))[0].expressions[0].value;
// The exact text of a number result, for nanoseconds a double cannot hold.
const text = (query) => rego({ query: `sprintf("%v", [${query}])`, strict: true }).match(/"value":"(-?[0-9]+)"/)[1];
const fails = (query, code, message) => assert.throws(
  () => rego({ query, strict: true }),
  (e) => e.code === code && e.message === message,
);

const JAN31 = '1675160430123456789';
const FEB29 = '1709202030123456789';
const MAY31 = '1685528430123456789';

test('add_date adds years, months and days, negative counts too', () => {
  assert.equal(text('time.add_date(1585852421593912000, 3, 9, 12)'), '1705257221593912000');
  assert.equal(text('time.add_date(1585852421593912000, -1, -1, -1)'), '1551465221593912000');
  assert.equal(text('time.add_date(0, 1.0, 0, 0)'), '31536000000000000');
});

test('add_date normalises overflow as Go does', () => {
  assert.equal(text(`time.add_date(${JAN31}, 0, 1, 0)`), '1677838830123456789');
  assert.equal(text(`time.add_date(${JAN31}, 0, 1, 1)`), '1677925230123456789');
  assert.equal(text(`time.add_date(${FEB29}, 1, 0, 0)`), '1740824430123456789');
  assert.equal(text(`time.add_date(${FEB29}, -1, 0, 0)`), '1677666030123456789');
  assert.equal(text(`time.add_date(${MAY31}, 1, -3, -45)`), '1705486830123456789');
});

test('add_date refuses a result outside the int64 nanosecond range', () => {
  fails('time.add_date(0, 2262, 1, 1)', 'eval_builtin_error', 'time.add_date: time outside of valid range');
  fails('time.add_date(-9223372036854775808, 0, 0, -1)', 'eval_builtin_error',
    'time.add_date: time outside of valid range');
});

test('add_date counts must be integers', () => {
  fails('time.add_date(0, 1.5, 0, 0)', 'eval_type_error',
    'time.add_date: operand 2 must be integer number but got floating-point number');
  fails('time.add_date(0, 0, 0, 0.5)', 'eval_type_error',
    'time.add_date: operand 4 must be integer number but got floating-point number');
});

test('diff between civil times, either way round', () => {
  assert.deepEqual(value('time.diff(0, 0)'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(value('time.diff(0, 86400000000000)'), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(value('time.diff(1000000000, 0)'), [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(value(`time.diff(${JAN31}, ${FEB29})`), [1, 0, 29, 0, 0, 0]);
  assert.deepEqual(value(`time.diff(${FEB29}, ${JAN31})`), [1, 0, 29, 0, 0, 0]);
  // Nanoseconds take no part, and a second borrowed across midnight borrows a day.
  assert.deepEqual(value('time.diff(0, 999999999)'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(value('time.diff(86399000000000, 86401000000000)'), [0, 0, 0, 0, 0, 2]);
});
