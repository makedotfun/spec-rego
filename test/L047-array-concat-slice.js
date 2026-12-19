// L047-array-concat-slice: array.concat, array.slice (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: concat joins the two arrays, slice clamps both indices into the array and is empty when the start
// is at or past the stop, and a wrong operand is an eval_type_error that strict mode raises and non-strict mode
// leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('array.concat joins two arrays', () => {
  assert.deepEqual(bound('x := array.concat([1, 2], [3, 4])'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := array.concat([], [1])'), [[1]]);
  assert.deepEqual(bound('x := array.concat([1], [])'), [[1]]);
  assert.deepEqual(bound('x := array.concat([], [])'), [[]]);
  assert.deepEqual(bound('array.concat([1], [2], x)'), [[1, 2]]);
});

test('array.slice takes a clamped range', () => {
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 1, 3)'), [[2, 3]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3], 0, 0)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], -4, -1)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 4, 1)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], -1, 2)'), [[1, 2]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3, 4, 5], 3, 6)'), [[4, 5]]);
  assert.deepEqual(bound('x := array.slice([], 1000, 2000)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3], 1000, 2000)'), [[]]);
  assert.deepEqual(bound('x := array.slice([1, 2, 3], 1.0, 2.0)'), [[2]]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := array.concat(input.b, [3, 4])', 'array.concat: operand 1 must be array but got object'],
    ['x := array.concat([1, 2], input.b)', 'array.concat: operand 2 must be array but got object'],
    ['x := array.slice(input.b, 0, 1)', 'array.slice: operand 1 must be array but got object'],
    ['x := array.slice([1, 2], input.s, 1)', 'array.slice: operand 2 must be number but got string'],
    ['x := array.slice([1, 2], 0, input.f)', 'array.slice: operand 3 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2], input.e, 2)', 'array.slice: operand 2 must be integer number but got floating-point number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"b":{"v1":"hello","v2":"goodbye"},"s":"a","f":1.5,"e":1e0}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
