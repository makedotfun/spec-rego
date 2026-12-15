// L039-rounding: abs, ceil, floor, round. Expected outcomes are OPA v1.23.0's: float64
// arithmetic, half away from zero for round, Go 'f' formatting of the result.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const raw = (expr, opts = {}) => rego({ query: `x := ${expr}`, ...opts });
const viaInput = (fn, x, strict = false) => raw(`${fn}(input.x)`, { input: JSON.stringify({ x }), strict });

test('abs, ceil, floor on ordinary values', () => {
  assert.equal(value('abs(-10)'), 10);
  assert.equal(value('abs(10)'), 10);
  assert.equal(value('abs(-1.5)'), 1.5);
  assert.equal(value('abs(0)'), 0);
  assert.equal(value('ceil(1.01)'), 2);
  assert.equal(value('ceil(1.5)'), 2);
  assert.equal(value('ceil(2222.2222222222)'), 2223);
  assert.equal(value('ceil(1)'), 1);
  assert.equal(value('ceil(-1.99999)'), -1);
  assert.equal(value('ceil(-1)'), -1);
  assert.equal(value('floor(1.01)'), 1);
  assert.equal(value('floor(1.5)'), 1);
  assert.equal(value('floor(99.99999)'), 99);
  assert.equal(value('floor(1)'), 1);
  assert.equal(value('floor(-1.001)'), -2);
  assert.equal(value('floor(-1)'), -1);
});

test('round is half away from zero', () => {
  assert.equal(value('round(1.4)'), 1);
  assert.equal(value('round(1.5)'), 2);
  assert.equal(value('round(2.5)'), 3);
  assert.equal(value('round(-1.4)'), -1);
  assert.equal(value('round(-1.5)'), -2);
  assert.equal(value('round(-2.5)'), -3);
  assert.equal(value('round(0.5)'), 1);
  assert.equal(value('round(-0.5)'), -1);
  assert.equal(value('round(13.37)'), 13);
  assert.deepEqual(rows('round(1.5, x)')[0].bindings, { x: 2 });
  assert.equal(rows('round(1.5, 1)').length, 0);
});

test('signed zero follows Go math', () => {
  assert.ok(raw('ceil(-0.5)').includes('"x":-0'));
  assert.ok(raw('round(-0.4)').includes('"x":-0'));
  assert.ok(raw('round(-0)').includes('"x":-0'));
  assert.ok(raw('ceil(-0)').includes('"x":-0'));
  assert.ok(raw('floor(-0)').includes('"x":-0'));
  assert.ok(raw('floor(0.5)').includes('"x":0}'));
  assert.ok(raw('abs(-0)').includes('"x":0}'));
  assert.ok(raw('abs(0)').includes('"x":0}'));
});

test('these compute in float64, not on the exact text', () => {
  assert.equal(value('ceil(1.0000000000000001)'), 1);
  assert.equal(value('floor(0.99999999999999999)'), 1);
  assert.equal(value('round(0.49999999999999999)'), 1);
  assert.equal(value('round(0.49999999999999994)'), 0);
  assert.ok(raw('abs(-9007199254740993)').includes('"x":9007199254740992'));
  assert.ok(raw('abs(-1.23456789012345678)').includes('"x":1.2345678901234567'));
  assert.ok(raw('ceil(9007199254740993)').includes('"x":9007199254740992'));
});

test('result text is Go FormatFloat f, never an exponent', () => {
  assert.ok(raw('round(1e21)').includes('"x":1000000000000000000000'));
  assert.ok(raw('abs(-1e21)').includes('"x":1000000000000000000000'));
  assert.ok(raw('abs(-1e-7)').includes('"x":0.0000001'));
  assert.ok(raw('abs(-1234567.8)').includes('"x":1234567.8'));
  assert.ok(raw('floor(1e30)').includes('"x":1000000000000000000000000000000'));
  assert.ok(raw('abs(-0.1)').includes('"x":0.1'));
});

test('a value past float64 range is a builtin error', () => {
  for (const fn of ['abs', 'ceil', 'floor', 'round']) {
    assert.throws(
      () => raw(`${fn}(1e400)`, { strict: true }),
      (err) => err.code === 'eval_builtin_error' && err.message === `${fn}: number too large`,
      fn,
    );
    assert.equal(raw(`${fn}(-1e400)`), '[]', fn);
  }
});

test('a non-number operand is the operand type error, in OPA\u2019s words', () => {
  for (const fn of ['abs', 'ceil', 'floor', 'round']) {
    assert.throws(
      () => viaInput(fn, 'a', true),
      (err) => err.code === 'eval_type_error'
        && err.message === `${fn}: operand 1 must be number but got string`,
      fn,
    );
    assert.equal(viaInput(fn, 'a'), '[]', fn);
  }
  assert.throws(
    () => viaInput('abs', [1], true),
    (err) => err.message === 'abs: operand 1 must be number but got array',
  );
});

test('a statically wrong operand or arity is a compile type error', () => {
  for (const query of ['x := abs("a")', 'x := ceil()', 'x := floor(1, 2, 3)', 'x := round(true)']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
