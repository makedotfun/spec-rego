// L094-duration: time.parse_duration_ns. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);
const ns = (s) => bound(`x := sprintf("%v", [time.parse_duration_ns(${JSON.stringify(s)})])`)[0];
const strictError = (s) => {
  try {
    rego({ query: `x := time.parse_duration_ns(${JSON.stringify(s)})`, strict: true });
  } catch (e) {
    return e;
  }
  return null;
};

test('Go units, compounds, fractions and signs', () => {
  assert.equal(ns('100ms'), '100000000');
  assert.equal(ns('1h30m'), '5400000000000');
  assert.equal(ns('1.5h'), '5400000000000');
  assert.equal(ns('.5s'), '500000000');
  assert.equal(ns('1.s'), '1000000000');
  assert.equal(ns('1µs'), '1000');
  assert.equal(ns('1μs'), '1000');
  assert.equal(ns('-1h'), '-3600000000000');
  assert.equal(ns('+1h'), '3600000000000');
  assert.equal(ns('0'), '0');
  assert.equal(ns('-0'), '0');
  assert.equal(ns('9223372036854775807ns'), '9223372036854775807');
  assert.equal(ns('-9223372036854775808ns'), '-9223372036854775808');
  // Fraction digits past the uint64 ceiling are dropped, scale and all.
  assert.equal(ns('1.999999999999999999999s'), '2000000000');
});

test('extended d, w and y units rewrite to hours', () => {
  assert.equal(ns('1d'), '86400000000000');
  assert.equal(ns('1w'), '604800000000000');
  assert.equal(ns('1y'), '31536000000000000');
  assert.equal(ns('1d2h'), '93600000000000');
  assert.equal(ns('1.5d'), '129600000000000');
  assert.equal(ns('.5d'), '43200000000000');
  assert.equal(ns('2w3d'), '1468800000000000');
  assert.equal(ns('0d'), '0');
  assert.equal(ns('0.0000000001d'), '8640');
});

test('refusals are undefined, and Go/OPA errors when strict', () => {
  for (const s of ['1', '', '9223372036854775808ns', '300y', '1.5.2d']) {
    assert.deepEqual(bound(`x := time.parse_duration_ns(${JSON.stringify(s)})`), [], s);
  }
  const cases = [
    ['1', 'time: missing unit in duration "1"'],
    ['1x', 'time: unknown unit "x" in duration "1x"'],
    ['', 'time: invalid duration ""'],
    ['1d1x', 'time: unknown unit "x" in duration "1d1x"'],
    ['1.5.2d', 'time: invalid duration "1.5.2d"'],
    ['1μsd', 'time: invalid duration "1μsd"'],
    ['1é', 'time: unknown unit "\\xc3\\xa9" in duration "1\\xc3\\xa9"'],
  ];
  for (const [s, message] of cases) {
    const e = strictError(s);
    assert.equal(e?.code, 'eval_builtin_error', s);
    assert.equal(e?.message, `time.parse_duration_ns: ${message}`, s);
  }
});
