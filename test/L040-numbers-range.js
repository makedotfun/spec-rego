// L040-numbers-range: numbers.range, numbers.range_step (DESIGN.md "Leaves").

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('numbers.range walks inclusively in either direction', () => {
  assert.deepEqual(value('numbers.range(0, 0)'), [0]);
  assert.deepEqual(value('numbers.range(-2, 3)'), [-2, -1, 0, 1, 2, 3]);
  assert.deepEqual(value('numbers.range(2, -3)'), [2, 1, 0, -1, -2, -3]);
  assert.deepEqual(value('numbers.range(5, 2)'), [5, 4, 3, 2]);
  assert.deepEqual(value('numbers.range(1.0, 3.0)'), [1, 2, 3]);
  assert.deepEqual(
    value('numbers.range(49649733057, 49649733060)'),
    [49649733057, 49649733058, 49649733059, 49649733060],
  );
});

test('numbers.range_step strides towards the bound and stops short of passing it', () => {
  assert.deepEqual(value('numbers.range_step(0, 10, 2)'), [0, 2, 4, 6, 8, 10]);
  assert.deepEqual(value('numbers.range_step(0, -10, 2)'), [0, -2, -4, -6, -8, -10]);
  assert.deepEqual(value('numbers.range_step(10, 3, 2)'), [10, 8, 6, 4]);
  assert.deepEqual(value('numbers.range_step(2, 2, 2)'), [2]);
  assert.deepEqual(value('numbers.range_step(2, 5, 2)'), [2, 4]);
  assert.deepEqual(value('numbers.range_step(0, 10, 99999999999999999999)'), [0]);
  assert.deepEqual(value('numbers.range_step(1024, 4096, 1024)'), [1024, 2048, 3072, 4096]);
});

test('operand errors in OPA words', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  assert.throws(strict('x := numbers.range(3.14, 4)'), (e) => e.code === 'eval_type_error'
    && e.message === 'numbers.range: operand 1 must be integer number but got floating-point number');
  assert.throws(strict('x := numbers.range(3, 3.14)'), (e) => e.code === 'eval_type_error'
    && e.message === 'numbers.range: operand 2 must be integer number but got floating-point number');
  assert.throws(strict('x := numbers.range_step(0, 10, -2)'), (e) => e.code === 'eval_builtin_error'
    && e.message === 'numbers.range_step: step must be a positive integer');
  assert.throws(strict('x := numbers.range_step(0, 10, 0)'), (e) => e.code === 'eval_builtin_error');
  assert.deepEqual(JSON.parse(rego({ query: 'x := numbers.range(3.14, 4)' })), []);
});
