// L040-numbers-range: numbers.range, numbers.range_step (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, strict = false) =>
  JSON.parse(rego({ query, strict })).map((row) => row.bindings?.x);
const failure = (query) => {
  try {
    rego({ query, strict: true });
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
  return 'no error';
};

test('numbers.range counts inclusively in the direction of the bounds', () => {
  assert.deepEqual(bound('x := numbers.range(1, 5)'), [[1, 2, 3, 4, 5]]);
  assert.deepEqual(bound('x := numbers.range(5, 1)'), [[5, 4, 3, 2, 1]]);
  assert.deepEqual(bound('x := numbers.range(3, 3)'), [[3]]);
  assert.deepEqual(bound('x := numbers.range(-2, 2)'), [[-2, -1, 0, 1, 2]]);
  assert.deepEqual(bound('x := numbers.range(1.0, 3e0)'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := numbers.range(9007199254740993, 9007199254740995)'), [
    [9007199254740993, 9007199254740994, 9007199254740995],
  ]);
});

test('numbers.range_step steps by a positive step toward the second bound', () => {
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 3)'), [[0, 3, 6, 9]]);
  assert.deepEqual(bound('x := numbers.range_step(10, 0, 3)'), [[10, 7, 4, 1]]);
  assert.deepEqual(bound('x := numbers.range_step(2, 2, 5)'), [[2]]);
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 99999999999999999999)'), [[0]]);
  assert.deepEqual(bound('x := numbers.range_step(-5, 5, 2.0)'), [[-5, -3, -1, 1, 3, 5]]);
});

test('floating-point operands and a non-positive step are OPA errors', () => {
  assert.equal(
    failure('x := numbers.range(1.5, 5)'),
    'eval_type_error: numbers.range: operand 1 must be integer number but got floating-point number',
  );
  assert.equal(
    failure('x := numbers.range(1, 5.5)'),
    'eval_type_error: numbers.range: operand 2 must be integer number but got floating-point number',
  );
  assert.equal(
    failure('x := numbers.range_step(0, 10, 0)'),
    'eval_builtin_error: numbers.range_step: step must be a positive integer',
  );
  assert.equal(
    failure('x := numbers.range_step(0, 10, -2)'),
    'eval_builtin_error: numbers.range_step: step must be a positive integer',
  );
  assert.equal(
    failure('x := numbers.range_step(0, 10, 2.5)'),
    'eval_type_error: numbers.range_step: operand 3 must be integer number but got floating-point number',
  );
});

test('a builtin error is undefined without strict', () => {
  assert.deepEqual(bound('x := numbers.range(1.5, 5)'), []);
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 0)'), []);
});
