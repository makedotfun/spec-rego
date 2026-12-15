// L092-time-parts: time.date, time.clock, time.weekday. Expected outcomes are OPA v1.23.0's:
// the UTC civil parts of an int64 of nanoseconds since the epoch, bare or as [nanoseconds, timezone].

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const viaInput = (fn, x, strict = false) =>
  rego({ query: `x := ${fn}(input.x)`, input: JSON.stringify({ x }), strict });
const strictError = (query, opts = {}) => {
  try {
    rego({ query, strict: true, ...opts });
  } catch (err) {
    return err;
  }
  throw new Error(`no error for ${query}`);
};

test('the epoch, and the seconds and days around it', () => {
  assert.deepEqual(value('time.date(0)'), [1970, 1, 1]);
  assert.deepEqual(value('time.clock(0)'), [0, 0, 0]);
  assert.equal(value('time.weekday(0)'), 'Thursday');
  assert.deepEqual(value('time.date(1000000000)'), [1970, 1, 1]);
  assert.deepEqual(value('time.clock(1000000000)'), [0, 0, 1]);
  assert.deepEqual(value('time.clock(86399999999999)'), [23, 59, 59]);
  assert.deepEqual(value('time.date(86400000000000)'), [1970, 1, 2]);
  assert.equal(value('time.weekday(86400000000000)'), 'Friday');
  // A negative instant belongs to the day it falls in, never the next one.
  assert.deepEqual(value('time.date(-1)'), [1969, 12, 31]);
  assert.deepEqual(value('time.clock(-1)'), [23, 59, 59]);
  assert.equal(value('time.weekday(-1)'), 'Wednesday');
  assert.deepEqual(value('time.date(-86400000000000)'), [1969, 12, 31]);
  assert.deepEqual(value('time.clock(-86400000000000)'), [0, 0, 0]);
  assert.deepEqual(value('time.date(-86400000000001)'), [1969, 12, 30]);
  assert.deepEqual(value('time.clock(-1000000000)'), [23, 59, 59]);
});

test('ordinary dates, leap days and the century rule', () => {
  assert.deepEqual(value('time.date(1517832000000000000)'), [2018, 2, 5]);
  assert.deepEqual(value('time.clock(1517832000000000000)'), [12, 0, 0]);
  assert.equal(value('time.weekday(1517832000000000000)'), 'Monday');
  assert.deepEqual(value('time.date(1582977600000000000)'), [2020, 2, 29]);
  assert.equal(value('time.weekday(1582977600000000000)'), 'Saturday');
  assert.deepEqual(value('time.date(1709208000000000000)'), [2024, 2, 29]);
  assert.equal(value('time.weekday(1709208000000000000)'), 'Thursday');
  assert.deepEqual(value('time.date(951782400000000000)'), [2000, 2, 29]); // divisible by 400: leap
  assert.deepEqual(value('time.date(-2203977600000000000)'), [1900, 2, 28]);
  assert.deepEqual(value('time.date(-2203891200000000000)'), [1900, 3, 1]); // divisible by 100 only: not leap
  assert.deepEqual(value('time.date(4107542400000000000)'), [2100, 3, 1]);
  assert.equal(value('time.weekday(4107542400000000000)'), 'Monday');
});

test('every weekday, in order from the epoch', () => {
  const names = ['Thursday', 'Friday', 'Saturday', 'Sunday', 'Monday', 'Tuesday', 'Wednesday'];
  for (const [i, name] of names.entries()) {
    assert.equal(value(`time.weekday(${i} * 86400000000000)`), name);
    assert.equal(value(`time.weekday(${i - 7} * 86400000000000)`), name);
  }
});

test('the int64 bounds are exact, and one past either is too big', () => {
  assert.deepEqual(value('time.date(9223372036854775807)'), [2262, 4, 11]);
  assert.deepEqual(value('time.clock(9223372036854775807)'), [23, 47, 16]);
  assert.equal(value('time.weekday(9223372036854775807)'), 'Friday');
  assert.deepEqual(value('time.date(-9223372036854775808)'), [1677, 9, 21]);
  assert.deepEqual(value('time.clock(-9223372036854775808)'), [0, 12, 43]);
  assert.equal(value('time.weekday(-9223372036854775808)'), 'Tuesday');
  for (const fn of ['time.date', 'time.clock', 'time.weekday']) {
    for (const stamp of ['9223372036854775808', '-9223372036854775809', '1582977600000000000000']) {
      const err = strictError(`x := ${fn}(${stamp})`);
      assert.equal(err.code, 'eval_builtin_error', `${fn} ${stamp}`);
      assert.equal(err.message, `${fn}: timestamp too big`, `${fn} ${stamp}`);
      assert.equal(rego({ query: `x := ${fn}(${stamp})` }), '[]');
    }
  }
});

test('whole-valued spellings stand; a fractional timestamp is too big', () => {
  assert.deepEqual(value('time.date(0.0)'), [1970, 1, 1]);
  assert.deepEqual(value('time.date(-0)'), [1970, 1, 1]);
  assert.deepEqual(value('time.clock(1e9)'), [0, 0, 1]);
  assert.equal(value('time.weekday(8.64e13)'), 'Friday');
  for (const stamp of ['1.5', '-0.5', '0.000000001', '1e100']) {
    const err = strictError(`x := time.date(${stamp})`);
    assert.equal(err.code, 'eval_builtin_error', stamp);
    assert.equal(err.message, 'time.date: timestamp too big', stamp);
    assert.equal(rego({ query: `x := time.date(${stamp})` }), '[]');
  }
});

test('the [nanoseconds, timezone] form, with "" and "UTC" both UTC', () => {
  assert.deepEqual(value('time.date([1517832000000000000, ""])'), [2018, 2, 5]);
  assert.deepEqual(value('time.date([1517832000000000000, "UTC"])'), [2018, 2, 5]);
  assert.deepEqual(value('time.clock([0, "UTC"])'), [0, 0, 0]);
  assert.equal(value('time.weekday([-1, ""])'), 'Wednesday');
  assert.deepEqual(value('time.date([0.0, "UTC"])'), [1970, 1, 1]);
  const err = strictError('x := time.date([0, "Nowhere/Special"])');
  assert.equal(err.code, 'eval_builtin_error');
  assert.equal(err.message, 'time.date: unknown time zone Nowhere/Special');
  assert.equal(rego({ query: 'x := time.date([0, "Nowhere/Special"])' }), '[]');
  const big = strictError('x := time.clock([9223372036854775808, "UTC"])');
  assert.equal(big.message, 'time.clock: timestamp too big');
});

test('a wrong operand is the operand type error, in OPA\u2019s words', () => {
  for (const [x, type] of [
    ['a', 'string'],
    [null, 'null'],
    [true, 'boolean'],
    [{}, 'object'],
    [[], 'array'],
    [[0], 'array'],
    [[0, 'UTC', 1], 'array'],
    [['0', 'UTC'], 'array'],
    [[0, 1], 'array'],
    [[null, 'UTC'], 'array'],
  ]) {
    assert.throws(
      () => viaInput('time.date', x, true),
      (err) =>
        err.code === 'eval_type_error' &&
        err.message === `time.date: operand 1 must be one of {number, array} but got ${type}`,
      JSON.stringify(x),
    );
    assert.equal(viaInput('time.date', x), '[]');
  }
  assert.throws(
    () => viaInput('time.weekday', 'a', true),
    (err) => err.message === 'time.weekday: operand 1 must be one of {number, array} but got string',
  );
});

test('the output argument form, and a statically wrong call', () => {
  assert.deepEqual(rows('time.date(0, x)')[0].bindings, { x: [1970, 1, 1] });
  assert.deepEqual(rows('time.weekday(0, x)')[0].bindings, { x: 'Thursday' });
  assert.equal(rows('time.clock(0, [1, 2, 3])').length, 0);
  for (const query of [
    'x := time.date()',
    'x := time.date(0, 1, 2)',
    'x := time.date("x")',
    'x := time.date([0, 1])',
    'x := time.date([0])',
    'x := time.clock(true)',
    'x := time.weekday(null)',
  ]) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
