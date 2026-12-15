import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const val = (q, strict = false) => JSON.parse(rego({ query: `x := ${q}`, strict }))[0].bindings.x;
const err = (q) => {
  try { rego({ query: `x := ${q}`, strict: true, input: '"a"' }); } catch (e) { return [e.code, e.message]; }
  return null;
};

test('concat joins, empties, nested values', () => {
  assert.deepEqual(val('array.concat([1, 2], [3, 4])'), [1, 2, 3, 4]);
  assert.deepEqual(val('array.concat([], [])'), []);
  assert.deepEqual(val('array.concat([{1, 2}], [[3]])'), [[1, 2], [3]]);
});

test('concat operand errors', () => {
  assert.deepEqual(err('array.concat(input, [])'),
    ['eval_type_error', 'array.concat: operand 1 must be array but got string']);
  assert.deepEqual(err('array.concat([], input)'),
    ['eval_type_error', 'array.concat: operand 2 must be array but got string']);
});

test('slice clamps like OPA', () => {
  assert.deepEqual(val('array.slice([1, 2, 3, 4, 5], 1, 3)'), [2, 3]);
  assert.deepEqual(val('array.slice([1, 2, 3, 4, 5], -4, -1)'), []);
  assert.deepEqual(val('array.slice([1, 2, 3, 4, 5], -1, 2)'), [1, 2]);
  assert.deepEqual(val('array.slice([1, 2, 3, 4, 5], 3, 6)'), [4, 5]);
  assert.deepEqual(val('array.slice([1, 2, 3], 1000, 2000)'), []);
  assert.deepEqual(val('array.slice([1, 2, 3], 1.0, 2e0)'), [2]);
});

test('slice index errors, and start past end skips stop', () => {
  assert.deepEqual(err('array.slice([1], 0.5, 1)'),
    ['eval_type_error', 'array.slice: operand 2 must be integer number but got floating-point number']);
  assert.deepEqual(err('array.slice([1], 0, input)'),
    ['eval_type_error', 'array.slice: operand 3 must be number but got string']);
  assert.deepEqual(JSON.parse(rego({ query: 'x := array.slice([1], 5, input)', strict: true, input: '"a"' }))[0].bindings.x, []);
  assert.deepEqual(err('array.slice(input, 0, 1)'),
    ['eval_type_error', 'array.slice: operand 1 must be array but got string']);
});
