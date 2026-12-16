// L047-array-concat-slice: `array.concat` and `array.slice` (DESIGN.md "Leaves", "Builtins"). Expected outcomes
// are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query) => JSON.parse(rego({ query })).map((row) => JSON.stringify(row.bindings ?? {}));

function strictError(query, message) {
  assert.throws(() => rego({ query, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('array.concat joins two arrays', () => {
  assert.deepEqual(bindings('x := array.concat([1, 2], [3, 4])'), ['{"x":[1,2,3,4]}']);
  assert.deepEqual(bindings('x := array.concat([], [])'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.concat([1, 2], [])'), ['{"x":[1,2]}']);
  assert.deepEqual(bindings('x := array.concat([], [3, 4])'), ['{"x":[3,4]}']);
  assert.deepEqual(bindings('x := array.concat([[1], {"a": 1}], [null, true, "s"])'), ['{"x":[[1],{"a":1},null,true,"s"]}']);
});

test('array.slice takes a range, stop excluded', () => {
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 1, 3)'), ['{"x":[2,3]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 0, 5)'), ['{"x":[1,2,3,4,5]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3], 0, 0)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 2, 2)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([], 0, 0)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 1.0, 3.0)'), ['{"x":[2,3]}']);
});

test('array.slice clamps indices into [0, length]', () => {
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], -4, -1)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], -1, 2)'), ['{"x":[1,2]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], -100, 3)'), ['{"x":[1,2,3]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 3, 6)'), ['{"x":[4,5]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 0, 1000)'), ['{"x":[1,2,3,4,5]}']);
  assert.deepEqual(bindings('x := array.slice([], 1000, 2000)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3], 1000, 2000)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3], -5, 100)'), ['{"x":[1,2,3]}']);
});

test('array.slice with stop before start is empty, not an error', () => {
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 4, 1)'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3, 4, 5], 5, 0)'), ['{"x":[]}']);
});

test('a wrong operand type is undefined without strict', () => {
  assert.deepEqual(bindings('x := array.concat({"a": 1}, [3, 4])'), []);
  assert.deepEqual(bindings('x := array.concat([1, 2], {"a": 1})'), []);
  assert.deepEqual(bindings('x := array.slice({"a": 1}, 0, 1)'), []);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3], "a", 2)'), []);
  assert.deepEqual(bindings('x := array.slice([1, 2, 3], 1.5, 2)'), []);
});

test('array.concat refuses a non-array operand in strict mode', () => {
  strictError('x := array.concat({"a": 1}, [3, 4])', 'array.concat: operand 1 must be array but got object');
  strictError('x := array.concat([1, 2], {"a": 1})', 'array.concat: operand 2 must be array but got object');
  strictError('x := array.concat("s", [])', 'array.concat: operand 1 must be array but got string');
  strictError('x := array.concat([], 1)', 'array.concat: operand 2 must be array but got number');
});

test('array.slice refuses a non-array first operand in strict mode', () => {
  strictError('x := array.slice({"a": 1}, 0, 1)', 'array.slice: operand 1 must be array but got object');
  strictError('x := array.slice("abc", 0, 1)', 'array.slice: operand 1 must be array but got string');
});

test('array.slice refuses a non-number index in strict mode', () => {
  strictError('x := array.slice([1, 2, 3], "a", 2)', 'array.slice: operand 2 must be number but got string');
  strictError('x := array.slice([1, 2, 3], 0, true)', 'array.slice: operand 3 must be number but got boolean');
});

test('array.slice refuses a non-integer index in strict mode', () => {
  strictError('x := array.slice([1, 2, 3], 1.5, 2)', 'array.slice: operand 2 must be int but got number');
  strictError('x := array.slice([1, 2, 3], 0, 2.5)', 'array.slice: operand 3 must be int but got number');
});
