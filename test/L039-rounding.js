// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: the operand
// is read as a 64-bit big.Float, round is half away from zero.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings.x);

test('ceil and floor', () => {
  assert.deepEqual(run('x := ceil(1.01)'), [2]);
  assert.deepEqual(run('x := ceil(-1.99999)'), [-1]);
  assert.deepEqual(run('x := ceil(-0.5)'), [0]);
  assert.deepEqual(run('x := floor(1.99)'), [1]);
  assert.deepEqual(run('x := floor(-1.001)'), [-2]);
  assert.deepEqual(run('x := floor(0.5)'), [0]);
  assert.deepEqual(run('x := ceil(2)'), [2]);
  assert.deepEqual(run('x := floor(-2)'), [-2]);
});

test('round is half away from zero', () => {
  assert.deepEqual(run('x := round(2.5)'), [3]);
  assert.deepEqual(run('x := round(-2.5)'), [-3]);
  assert.deepEqual(run('x := round(2.4)'), [2]);
  assert.deepEqual(run('x := round(-2.4)'), [-2]);
  assert.deepEqual(run('x := round(0.5)'), [1]);
  assert.deepEqual(run('x := round(-0.5)'), [-1]);
  assert.deepEqual(run('x := round(0.4999)'), [0]);
});

test('abs', () => {
  assert.deepEqual(run('x := abs(-10)'), [10]);
  assert.deepEqual(run('x := abs(1.5)'), [1.5]);
  assert.deepEqual(run('x := abs(-1.5)'), [1.5]);
  assert.deepEqual(run('x := abs(0)'), [0]);
});

test('exponent and large values go through the 64-bit float', () => {
  assert.deepEqual(run('x := ceil(1e3)'), [1000]);
  assert.deepEqual(run('x := floor(123456789012345678901234567890.5)'), [123456789012345680000000000000]);
  assert.deepEqual(run('x := abs(-1e-3)'), [0.001]);
});

test('a non-number operand is the type error, strict or not', () => {
  assert.throws(() => rego({ query: 'x := ceil(input)', input: '"a"', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'ceil: operand 1 must be number but got string');
  assert.deepEqual(run('x := ceil(input)', { input: '"a"' }), []);
});
