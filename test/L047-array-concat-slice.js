// L047-array-concat-slice: array.concat, array.slice (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: concat joins two arrays element for element, and slice takes [start, stop) with a
// negative start clamped to 0, a stop past the end clamped to the length, and [] when start >= stop.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('array.concat joins the two arrays, in order, duplicates standing', () => {
  assert.deepEqual(value('array.concat([1, 2], [3, 4])'), [1, 2, 3, 4]);
  assert.deepEqual(value('array.concat([], [])'), []);
  assert.deepEqual(value('array.concat([], [1])'), [1]);
  assert.deepEqual(value('array.concat([1], [])'), [1]);
  assert.deepEqual(value('array.concat([1, 1], [1])'), [1, 1, 1]);
  assert.deepEqual(value('array.concat(["a", "b"], ["c"])'), ['a', 'b', 'c']);
});

test('array.concat keeps elements as they stand, never flattened or merged', () => {
  assert.deepEqual(value('array.concat([[1, 2]], [[3]])'), [[1, 2], [3]]);
  assert.deepEqual(value('array.concat([{"a": 1}], [{"b": 2}])'), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(value('array.concat([null, true, "s", 1.5], [{1, 2}])'), [null, true, 's', 1.5, [1, 2]]);
  assert.deepEqual(value('array.concat([[]], [{}])'), [[], {}]);
  // A number element keeps its own text through the join.
  assert.ok(rego({ query: 'x := array.concat([1.0], [2e3])' }).includes('"x":[1.0,2e3]'));
});

test('array.slice takes [start, stop), the stop excluded', () => {
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], 1, 3)'), [2, 3]);
  assert.deepEqual(value('array.slice([1, 2, 3], 0, 3)'), [1, 2, 3]);
  assert.deepEqual(value('array.slice([1, 2, 3], 0, 1)'), [1]);
  assert.deepEqual(value('array.slice([1, 2, 3], 2, 3)'), [3]);
  assert.deepEqual(value('array.slice([1, 2, 3], 0, 0)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 1, 1)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 3, 3)'), []);
  assert.deepEqual(value('array.slice([], 0, 0)'), []);
  assert.deepEqual(value('array.slice([[1], [2], [3]], 1, 2)'), [[2]]);
  assert.deepEqual(value('array.slice(["a", null, true], 1, 3)'), [null, true]);
});

test('array.slice indices clamp; they never count from the end', () => {
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], -1, 2)'), [1, 2]);
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], -100, 100)'), [1, 2, 3, 4, 5]);
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], 3, 6)'), [4, 5]);
  assert.deepEqual(value('array.slice([1, 2, 3], 1, 1000)'), [2, 3]);
  assert.deepEqual(value('array.slice([1, 2, 3], -1000, -999)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], -4, -1)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 0, -1)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 1000, 2000)'), []);
  assert.deepEqual(value('array.slice([], 1000, 2000)'), []);
  assert.deepEqual(value('array.slice([], -5, 5)'), []);
});

test('array.slice with start >= stop is empty, however they got there', () => {
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], 4, 1)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 2, 0)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 5, 3)'), []);
  assert.deepEqual(value('array.slice([1, 2, 3], 3, 2)'), []);
});

test('array.slice indices are integer numbers: 1.0 and 1e2 are, -0 is 0', () => {
  assert.deepEqual(value('array.slice([1, 2, 3, 4, 5], 1.0, 3e0)'), [2, 3]);
  assert.deepEqual(value('array.slice([1, 2, 3], -0, 2)'), [1, 2]);
  assert.deepEqual(value('array.slice([1, 2, 3], 0, 1e2)'), [1, 2, 3]);
  assert.deepEqual(value('array.slice([1, 2, 3], 2.000, 3.00)'), [3]);
  // The ends of a Go int still convert, and clamp like any other index.
  assert.deepEqual(value('array.slice([1, 2, 3], -9223372036854775808, 9223372036854775807)'), [1, 2, 3]);
});

test('operand type errors, in OPA words, strict and not', () => {
  const cases = [
    ['x := array.concat(input.a, [3, 4])', '{"a":{"v1":"hello"}}',
      'array.concat: operand 1 must be array but got object'],
    ['x := array.concat([1, 2], input.a)', '{"a":{"v1":"hello"}}',
      'array.concat: operand 2 must be array but got object'],
    ['x := array.concat(input.a, [1])', '{"a":"ab"}', 'array.concat: operand 1 must be array but got string'],
    ['x := array.concat([1], input.a)', '{"a":null}', 'array.concat: operand 2 must be array but got null'],
    ['x := array.concat([1], input.a)', '{"a":2}', 'array.concat: operand 2 must be array but got number'],
    ['x := array.concat([1], input.a)', '{"a":true}', 'array.concat: operand 2 must be array but got boolean'],
    ['x := array.slice(input.a, 0, 1)', '{"a":{}}', 'array.slice: operand 1 must be array but got object'],
    ['x := array.slice(input.a, 0, 1)', '{"a":"abc"}', 'array.slice: operand 1 must be array but got string'],
    ['x := array.slice([1, 2, 3], input.a, 2)', '{"a":"1"}',
      'array.slice: operand 2 must be integer number but got string'],
    ['x := array.slice([1, 2, 3], 0, input.a)', '{"a":null}',
      'array.slice: operand 3 must be integer number but got null'],
    ['x := array.slice([1, 2, 3], input.a, 2)', '{"a":[1]}',
      'array.slice: operand 2 must be integer number but got array'],
    ['x := array.slice([1, 2, 3], 0, input.a)', '{"a":true}',
      'array.slice: operand 3 must be integer number but got boolean'],
    ['x := array.slice([1, 2, 3], 0, input.a)', '{"a":{}}',
      'array.slice: operand 3 must be integer number but got object'],
  ];
  for (const [query, input, message] of cases) {
    assert.throws(
      () => rego({ query, input, strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === message,
      message,
    );
    assert.deepEqual(JSON.parse(rego({ query, input })), [], message);
  }
});

test('a fractional or out-of-range index is refused as a floating-point number', () => {
  const cases = [
    ['x := array.slice([1, 2, 3], 0.5, 2)',
      'array.slice: operand 2 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2, 3], 0, 2.5)',
      'array.slice: operand 3 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2, 3], -0.5, 2)',
      'array.slice: operand 2 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2, 3], 0, 1e-3)',
      'array.slice: operand 3 must be integer number but got floating-point number'],
    // Past the range of a Go int the index does not convert, however far it would have clamped.
    ['x := array.slice([1, 2, 3], 0, 9223372036854775808)',
      'array.slice: operand 3 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2, 3], -9223372036854775809, 2)',
      'array.slice: operand 2 must be integer number but got floating-point number'],
    ['x := array.slice([1, 2, 3], 0, 1e30)',
      'array.slice: operand 3 must be integer number but got floating-point number'],
  ];
  for (const [query, message] of cases) {
    assert.throws(
      () => rego({ query, strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === message,
      message,
    );
    assert.deepEqual(JSON.parse(rego({ query })), [], message);
  }
});

test('operands are checked in order: the first wrong one is the error', () => {
  assert.throws(
    () => rego({ query: 'x := array.concat(input.a, input.b)', input: '{"a":{},"b":"s"}', strict: true }),
    (e) => e.message === 'array.concat: operand 1 must be array but got object',
  );
  assert.throws(
    () => rego({ query: 'x := array.slice(input.a, 0.5, input.b)', input: '{"a":{},"b":"s"}', strict: true }),
    (e) => e.message === 'array.slice: operand 1 must be array but got object',
  );
  assert.throws(
    () => rego({ query: 'x := array.slice([1], 0.5, input.a)', input: '{"a":"s"}', strict: true }),
    (e) => e.message === 'array.slice: operand 2 must be integer number but got floating-point number',
  );
});
