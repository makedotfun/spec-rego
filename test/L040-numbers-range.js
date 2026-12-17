// L040-numbers-range: numbers.range, numbers.range_step (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's, compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s":"a","f":3.14,"neg":-2}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('range runs either direction, inclusive, at any size', () => {
  assert.deepEqual(bound('x := numbers.range(0, 0)'), [[0]]);
  assert.deepEqual(bound('x := numbers.range(-2, 3)'), [[-2, -1, 0, 1, 2, 3]]);
  assert.deepEqual(bound('x := numbers.range(5, 2)'), [[5, 4, 3, 2]]);
  assert.deepEqual(bound('x := numbers.range(49649733057, 49649733059)'),
    [[49649733057, 49649733058, 49649733059]]);
  assert.equal(run('x := numbers.range(1.0, 1e1)'),
    '[{"bindings":{"x":[1,2,3,4,5,6,7,8,9,10]},"expressions":[{"text":"x := numbers.range(1.0, 1e1)","value":true}]}]');
});

test('range_step steps toward the stop and refuses a step that is not positive', () => {
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 2)'), [[0, 2, 4, 6, 8, 10]]);
  assert.deepEqual(bound('x := numbers.range_step(10, 3, 2)'), [[10, 8, 6, 4]]);
  assert.deepEqual(bound('x := numbers.range_step(0, -10, 3)'), [[0, -3, -6, -9]]);
  assert.deepEqual(bound('x := numbers.range_step(0, 10, 99999999999999999999)'), [[0]]);
  error('x := numbers.range_step(0, 10, input.neg)', 'eval_builtin_error',
    'numbers.range_step: numbers.range_step: step must be a positive integer');
  error('x := numbers.range_step(0, 10, 0)', 'eval_builtin_error',
    'numbers.range_step: numbers.range_step: step must be a positive integer');
});

test('a non-integer operand is the builtin type error', () => {
  error('x := numbers.range(input.f, 4)', 'eval_type_error',
    'numbers.range: operand 1 must be integer number but got floating-point number');
  error('x := numbers.range(3, input.f)', 'eval_type_error',
    'numbers.range: operand 2 must be integer number but got floating-point number');
  error('x := numbers.range_step(0, 10, input.f)', 'eval_type_error',
    'numbers.range_step: operand 3 must be integer number but got floating-point number');
  error('x := numbers.range(input.s, 4)', 'eval_type_error',
    'numbers.range: operand 1 must be integer but got string');
});
