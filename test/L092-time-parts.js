// L092-time-parts: time.date, time.clock, time.weekday (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's, from examples/L092-time-parts.json and the int64 nanosecond bounds.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query) => JSON.parse(rego({ query, strict: true }))[0].expressions[0].value;
const fails = (query, code, message) => assert.throws(
  () => rego({ query, strict: true }),
  (e) => e.code === code && e.message === message,
);

test('date, clock and weekday at the epoch and after it', () => {
  assert.deepEqual(value('time.date(0)'), [1970, 1, 1]);
  assert.deepEqual(value('time.clock(1000000000)'), [0, 0, 1]);
  assert.equal(value('time.weekday(0)'), 'Thursday');
  assert.deepEqual(value('time.date(1517814000000000000)'), [2018, 2, 5]);
  assert.deepEqual(value('time.clock(1517832000000000000)'), [12, 0, 0]);
  assert.equal(value('time.weekday(1518350400000000000)'), 'Sunday');
  assert.deepEqual(value('time.date(1582977600000000000)'), [2020, 2, 29]);
});

test('the [nanoseconds, zone] form, empty and UTC', () => {
  assert.deepEqual(value('time.date([1517832000000000000, ""])'), [2018, 2, 5]);
  assert.deepEqual(value('time.clock([1517832000000000000, "UTC"])'), [12, 0, 0]);
  assert.deepEqual(value('time.date([-1, "UTC"])'), [1969, 12, 31]);
  assert.deepEqual(value('time.clock(-1)'), [23, 59, 59]);
  assert.equal(value('time.weekday(-86400000000000)'), 'Wednesday');
});

test('the ends of the int64 nanosecond range', () => {
  assert.deepEqual(value('time.date(-9223372036854775808)'), [1677, 9, 21]);
  assert.deepEqual(value('time.clock(-9223372036854775808)'), [0, 12, 43]);
  assert.deepEqual(value('time.date(9223372036854775807)'), [2262, 4, 11]);
  assert.deepEqual(value('time.clock(9223372036854775807)'), [23, 47, 16]);
});

test('a timestamp that is no exact int64 is too big, fractions included', () => {
  fails('time.date(9223372036854775808)', 'eval_builtin_error', 'time.date: timestamp too big');
  fails('time.clock(1.5)', 'eval_builtin_error', 'time.clock: timestamp too big');
  fails('time.weekday(-9223372036854775809)', 'eval_builtin_error', 'time.weekday: timestamp too big');
});
