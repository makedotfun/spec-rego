// L093-time-arith: time.add_date, time.diff. Expected outcomes are OPA v1.23.0's: Go's AddDate
// normalisation in UTC, and OPA's calendar difference (earlier from later, whole seconds only).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
// Nanosecond results pass through the raw result text, never a double.
const added = (expr) => {
  const match = /"x":(-?[0-9]+)/.exec(rego({ query: `x := ${expr}` }));
  assert.ok(match, expr);
  return match[1];
};
const diffed = (expr) => rows(`x := ${expr}`)[0]?.bindings?.x;
const strictError = (query, opts = {}) => {
  try {
    rego({ query, strict: true, ...opts });
  } catch (err) {
    return err;
  }
  throw new Error(`no error for ${query}`);
};
const viaInput = (query, x, strict = false) =>
  rego({ query, input: JSON.stringify({ x }), strict });

test('time.add_date from the epoch, in each unit and both directions', () => {
  assert.equal(added('time.add_date(0, 0, 0, 0)'), '0');
  assert.equal(added('time.add_date(0, 1, 0, 0)'), '31536000000000000'); // 1971-01-01
  assert.equal(added('time.add_date(0, -1, 0, 0)'), '-31536000000000000'); // 1969-01-01
  assert.equal(added('time.add_date(0, 0, 12, 0)'), '31536000000000000');
  assert.equal(added('time.add_date(0, 0, 25, 0)'), '65750400000000000'); // 1972-02-01
  assert.equal(added('time.add_date(0, 0, -1, 0)'), '-2678400000000000'); // 1969-12-01
  assert.equal(added('time.add_date(0, 0, 0, 365)'), '31536000000000000');
  assert.equal(added('time.add_date(0, 0, 0, -1)'), '-86400000000000'); // 1969-12-31
  assert.equal(added('time.add_date(1585852421593912000, 3, 9, 12)'), '1705257221593912000');
  assert.equal(added('time.add_date(1585852421593912000, -1, -1, -1)'), '1551465221593912000');
  // Large counts that cancel still land exactly, a whole 400-year cycle included.
  assert.equal(added('time.add_date(0, 1000000, -12000000, 0)'), '0');
  assert.equal(added('time.add_date(0, 400, 0, -146097)'), '0');
});

test('month and day overflow roll over as Go normalises, never clamping', () => {
  const jan31 = '1675160430123456789'; // 2023-01-31T10:20:30.123456789Z
  assert.equal(added(`time.add_date(${jan31}, 0, 1, 0)`), '1677838830123456789'); // Mar 3
  assert.equal(added(`time.add_date(${jan31}, 0, 1, 1)`), '1677925230123456789'); // Mar 4
  assert.equal(added('time.add_date(1675123200000000000, 0, -1, 0)'), '1672444800000000000');
  assert.equal(added('time.add_date(1685491200000000000, 0, 1, 0)'), '1688169600000000000'); // Jul 1
  assert.equal(added('time.add_date(1706659200000000000, 0, 1, 0)'), '1709337600000000000'); // Mar 2
  // Subtracting a month from a month end rolls forward again, as Go's Date does.
  assert.equal(added('time.add_date(1680220800000000000, 0, -1, 0)'), '1677801600000000000');
  assert.equal(added('time.add_date(1698793200000000000, 0, -1, 0)'), '1696201200000000000'); // Oct 1, 23:00
  const feb29 = '1709202030123456789'; // 2024-02-29T10:20:30.123456789Z
  assert.equal(added(`time.add_date(${feb29}, 1, 0, 0)`), '1740824430123456789'); // 2025-03-01
  assert.equal(added(`time.add_date(${feb29}, -1, 0, 0)`), '1677666030123456789'); // 2023-03-01
  assert.equal(added('time.add_date(1709164800000000000, 4, 0, 0)'), '1835395200000000000');
  assert.equal(added('time.add_date(1685491200000000000, 1, -3, -45)'), '1705449600000000000');
});

test('leap years follow the century rule, and negative instants keep their day', () => {
  assert.equal(added('time.add_date(-2203977600000000000, 0, 0, 1)'), '-2203891200000000000'); // 1900
  assert.equal(added('time.add_date(951696000000000000, 0, 0, 1)'), '951782400000000000'); // 2000-02-29
  assert.equal(added('time.add_date(4107456000000000000, 0, 0, 1)'), '4107542400000000000'); // 2100
  assert.equal(added('time.add_date(-1, 0, 0, 1)'), '86399999999999');
  assert.equal(added('time.add_date(-1, 0, 1, 0)'), '2678399999999999'); // 1970-01-31, last ns
  assert.equal(added('time.add_date(-86400000000000, 0, 0, -1)'), '-172800000000000');
});

test('the int64 bounds are exact, and a result past either is outside the valid range', () => {
  assert.equal(added('time.add_date(9223372036854775807, 0, 0, 0)'), '9223372036854775807');
  assert.equal(added('time.add_date(-9223372036854775808, 0, 0, 0)'), '-9223372036854775808');
  assert.equal(added('time.add_date(0, 292, 0, 0)'), '9214646400000000000'); // 2262-01-01
  for (const expr of [
    'time.add_date(0, 2262, 1, 1)',
    'time.add_date(-9223372036854775808, 0, 0, -1)',
    'time.add_date(9223372036854775807, 0, 0, 1)',
    'time.add_date(0, 293, 0, 0)',
    'time.add_date(0, -400, 0, 0)',
    'time.add_date(0, 100000, 0, 0)',
    'time.add_date(0, 0, 1000000, 0)',
    'time.add_date(0, 0, 0, -1000000)',
  ]) {
    const err = strictError(`x := ${expr}`);
    assert.equal(err.code, 'eval_builtin_error', expr);
    assert.equal(err.message, 'time.add_date: time outside of valid range', expr);
    assert.equal(rego({ query: `x := ${expr}` }), '[]', expr);
  }
});

test('whole-valued spellings stand; fractional and past-int64 operands are the integer error', () => {
  assert.equal(added('time.add_date(0, 1.0, 0, 0)'), '31536000000000000');
  assert.equal(added('time.add_date(0.0, 1e1, 0, 0)'), '315532800000000000'); // 1980-01-01
  assert.equal(added('time.add_date(1e9, 0, 0, 0)'), '1000000000');
  assert.equal(added('time.add_date(-0, -0.0, 0, 0)'), '0');
  const bad = [
    ['time.add_date(1.5, 0, 0, 0)', 1],
    ['time.add_date(0, 1.5, 0, 0)', 2],
    ['time.add_date(0, 0, -0.5, 0)', 3],
    ['time.add_date(0, 0, 0, 0.5)', 4],
    ['time.add_date(9223372036854775808, 0, 0, 0)', 1],
    ['time.add_date(0, 9223372036854775808, 0, 0)', 2],
    ['time.add_date(0, 0, 1e100, 0)', 3],
    ['time.add_date(0, 0, 0, -9223372036854775809)', 4],
  ];
  for (const [expr, pos] of bad) {
    const err = strictError(`x := ${expr}`);
    assert.equal(err.code, 'eval_type_error', expr);
    assert.equal(
      err.message,
      `time.add_date: operand ${pos} must be integer number but got floating-point number`,
      expr,
    );
    assert.equal(rego({ query: `x := ${expr}` }), '[]', expr);
  }
  for (const [query, pos, type] of [
    ['x := time.add_date(input.x, 0, 0, 0)', 1, 'string'],
    ['x := time.add_date(0, input.x, 0, 0)', 2, 'boolean'],
    ['x := time.add_date(0, 0, input.x, 0)', 3, 'null'],
    ['x := time.add_date(0, 0, 0, input.x)', 4, 'array'],
  ]) {
    const value = { string: 'a', boolean: true, null: null, array: [] }[type];
    assert.throws(
      () => viaInput(query, value, true),
      (err) =>
        err.code === 'eval_type_error' &&
        err.message === `time.add_date: operand ${pos} must be number but got ${type}`,
      query,
    );
    assert.equal(viaInput(query, value), '[]', query);
  }
});

test('time.diff at and around the epoch, in either order', () => {
  assert.deepEqual(diffed('time.diff(0, 0)'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(diffed('time.diff(0, 86400000000000)'), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(diffed('time.diff(86400000000000, 0)'), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(diffed('time.diff(1000000000, 0)'), [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(diffed('time.diff(-1000000000, 0)'), [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(diffed('time.diff(-86400000000000, 86400000000000)'), [0, 0, 2, 0, 0, 0]);
  // Nanoseconds below a second never count; the clock fields alone are compared.
  assert.deepEqual(diffed('time.diff(0, 999999999)'), [0, 0, 0, 0, 0, 0]);
  assert.deepEqual(diffed('time.diff(900000000, 1100000000)'), [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(diffed('time.diff(1000000000, 1999999999)'), [0, 0, 0, 0, 0, 0]);
});

test('time.diff borrows through the calendar', () => {
  const cases = [
    // 2023-01-31 to 2023-03-01: two months less thirty days, borrowed from January.
    ['1675160430000000000', '1677666030000000000', [0, 1, 1, 0, 0, 0]],
    ['1675123200000000000', '1677542400000000000', [0, 0, 28, 0, 0, 0]], // Jan 31 to Feb 28
    ['1709164800000000000', '1740700800000000000', [0, 11, 28, 0, 0, 0]], // leap day to Feb 28
    ['1709164800000000000', '1740787200000000000', [1, 0, 1, 0, 0, 0]], // leap day to Mar 1
    ['1609459199000000000', '1609459200000000000', [0, 0, 0, 0, 0, 1]], // across the year end
    ['1517832000000000000', '1680872709000000000', [5, 2, 2, 1, 5, 9]],
    ['1680220800000000000', '1682812800000000000', [0, 0, 30, 0, 0, 0]], // Mar 31 to Apr 30
    ['1698793200000000000', '1701306000000000000', [0, 0, 29, 2, 0, 0]],
    ['1673784000000000000', '1705230000000000000', [0, 11, 29, 23, 0, 0]],
    // The whole int64 span, its sub-second parts ignored.
    ['-9223372036854775808', '9223372036854775807', [584, 6, 20, 23, 34, 33]],
  ];
  for (const [a, b, want] of cases) {
    assert.deepEqual(diffed(`time.diff(${a}, ${b})`), want, `${a} ${b}`);
    assert.deepEqual(diffed(`time.diff(${b}, ${a})`), want, `${b} ${a}`);
  }
});

test('time.diff takes [nanoseconds, timezone], with "" and "UTC" both UTC', () => {
  assert.deepEqual(diffed('time.diff([0, "UTC"], [86400000000000, ""])'), [0, 0, 1, 0, 0, 0]);
  assert.deepEqual(diffed('time.diff([0.0, ""], 1000000000)'), [0, 0, 0, 0, 0, 1]);
  assert.deepEqual(diffed('time.diff(1e9, [0, "UTC"])'), [0, 0, 0, 0, 0, 1]);
  for (const [expr, zone] of [
    ['time.diff([0, "Nowhere/Special"], 0)', 'Nowhere/Special'],
    ['time.diff(0, [0, "Local"])', 'Local'],
    ['time.diff([0, "+05:00"], 0)', '+05:00'],
  ]) {
    const err = strictError(`x := ${expr}`);
    assert.equal(err.code, 'eval_builtin_error', expr);
    assert.equal(err.message, `time.diff: unknown time zone ${zone}`, expr);
    assert.equal(rego({ query: `x := ${expr}` }), '[]', expr);
  }
});

test('time.diff refuses a fractional or past-int64 timestamp as too big', () => {
  for (const expr of [
    'time.diff(1.5, 0)',
    'time.diff(0, -0.5)',
    'time.diff(9223372036854775808, 0)',
    'time.diff(0, -9223372036854775809)',
    'time.diff([1e100, "UTC"], 0)',
  ]) {
    const err = strictError(`x := ${expr}`);
    assert.equal(err.code, 'eval_builtin_error', expr);
    assert.equal(err.message, 'time.diff: timestamp too big', expr);
    assert.equal(rego({ query: `x := ${expr}` }), '[]', expr);
  }
});

test('a wrong time.diff operand is the operand type error, naming its position', () => {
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
  ]) {
    for (const [query, pos] of [
      ['x := time.diff(input.x, 0)', 1],
      ['x := time.diff(0, input.x)', 2],
    ]) {
      assert.throws(
        () => viaInput(query, x, true),
        (err) =>
          err.code === 'eval_type_error' &&
          err.message ===
            `time.diff: operand ${pos} must be one of {number, array} but got ${type}`,
        `${query} ${JSON.stringify(x)}`,
      );
      assert.equal(viaInput(query, x), '[]', query);
    }
  }
});

test('the output argument form, and a statically wrong call', () => {
  assert.equal(rows('time.add_date(0, 1, 0, 0, x)')[0].bindings.x, 31536000000000000);
  assert.deepEqual(rows('time.diff(0, 1000000000, x)')[0].bindings, { x: [0, 0, 0, 0, 0, 1] });
  assert.equal(rows('time.diff(0, 0, [1, 2, 3, 4, 5, 6])').length, 0);
  for (const query of [
    'x := time.add_date(0, 1, 0)',
    'x := time.add_date("x", 1, 0, 0)',
    'x := time.add_date([0, "UTC"], 1, 0, 0)',
    'x := time.diff(0)',
    'x := time.diff("x", 0)',
    'x := time.diff([0, 1], 0)',
    'x := time.diff([0], 0)',
  ]) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
