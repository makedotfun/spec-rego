// L039-rounding: abs, ceil, floor, round (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: an integer
// operand is exact however many digits it has, a fraction goes through a 64-bit big.Float, round is half away
// from zero, and a wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves
// undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('abs drops the sign', () => {
  assert.deepEqual(bound('x := abs(-10)'), [10]);
  assert.deepEqual(bound('x := abs(10)'), [10]);
  assert.deepEqual(bound('x := abs(-1.5)'), [1.5]);
  assert.deepEqual(bound('x := abs(0)'), [0]);
  assert.deepEqual(bound('abs(-4, x)'), [4]);
  const input = '{"v":-123456789012345678901234567890}';
  assert.ok(rego({ query: 'x := abs(input.v)', input }).includes('123456789012345678901234567890'));
});

test('ceil rounds up and floor rounds down', () => {
  assert.deepEqual(bound('x := ceil(1.01)'), [2]);
  assert.deepEqual(bound('x := ceil(1.5)'), [2]);
  assert.deepEqual(bound('x := ceil(1)'), [1]);
  assert.deepEqual(bound('x := ceil(-1.99999)'), [-1]);
  assert.deepEqual(bound('x := ceil(-0.5)'), [0]);
  assert.deepEqual(bound('x := floor(1.01)'), [1]);
  assert.deepEqual(bound('x := floor(99.99999)'), [99]);
  assert.deepEqual(bound('x := floor(1)'), [1]);
  assert.deepEqual(bound('x := floor(-1.001)'), [-2]);
  assert.deepEqual(bound('x := floor(-0.5)'), [-1]);
  assert.deepEqual(bound('ceil(2222.2222222222, x)'), [2223]);
  assert.deepEqual(bound('x := ceil(1e3)'), [1000]);
});

test('round is half away from zero', () => {
  assert.deepEqual(bound('x := round(2.5)'), [3]);
  assert.deepEqual(bound('x := round(-2.5)'), [-3]);
  assert.deepEqual(bound('x := round(2.4)'), [2]);
  assert.deepEqual(bound('x := round(-2.4)'), [-2]);
  assert.deepEqual(bound('x := round(0.5)'), [1]);
  assert.deepEqual(bound('x := round(-0.5)'), [-1]);
  assert.deepEqual(bound('x := round(-0.4)'), [0]);
  assert.deepEqual(bound('x := round(3)'), [3]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  for (const name of ['abs', 'ceil', 'floor', 'round']) {
    const query = `x := ${name}(input.v)`;
    const input = '{"v":"hello"}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message: `${name}: operand 1 must be number but got string`,
    });
  }
});
