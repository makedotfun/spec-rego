// L047-array-concat-slice: array.concat, array.slice (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, compared as whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s":"a","n":7.2,"neg":-1,"arr":[1,2,3],"obj":{"a":1}}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('concat and slice with OPA clamping', () => {
  assert.deepEqual(bound('x := array.concat([1, 2], [3, 4])'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := array.concat([], [])'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 1, 3)'), [[2, 3]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3], 0, 0)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], -4, -1)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 4, 1)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], -1, 2)'), [[1, 2]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 3, 6)'), [[4, 5]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3], 1000, 2000)'), [[]]);
  assert.equal(run('x := array.concat([1], [2])'),
    '[{"bindings":{"x":[1,2]},"expressions":[{"text":"x := array.concat([1], [2])","value":true}]}]');
});

test('wrong operand types are the builtin type errors', () => {
  error('x := array.concat(input.obj, [3])', 'eval_type_error',
    'array.concat: operand 1 must be array but got object');
  error('x := array.concat([1], input.obj)', 'eval_type_error',
    'array.concat: operand 2 must be array but got object');
  error('x := array.slice(input.arr, input.n, 2)', 'eval_type_error',
    'array.slice: operand 2 must be integer number but got floating-point number');
});

test('a start past the end answers empty before the stop is read', () => {
  assert.equal(run('x := array.slice([1,2,3], 3, input.n)'),
    '[{"bindings":{"x":[]},"expressions":[{"text":"x := array.slice([1,2,3], 3, input.n)","value":true}]}]');
  assert.equal(run('x := array.slice([], 0, input.obj)'),
    '[{"bindings":{"x":[]},"expressions":[{"text":"x := array.slice([], 0, input.obj)","value":true}]}]');
});

test('an index past int64 or in exponent form is the floating-point error', () => {
  error('x := array.slice([1,2,3], 0, 9223372036854775808)', 'eval_type_error',
    'array.slice: operand 3 must be integer number but got floating-point number');
  error('x := array.slice([1,2,3], -9223372036854775809, 2)', 'eval_type_error',
    'array.slice: operand 2 must be integer number but got floating-point number');
});
