// L045-min-max: max, min over arrays and sets (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: the extreme element under the total order, empty collection undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, strict = false) => rego({ query, strict });
const bindings = (query, strict) => JSON.parse(run(query, strict)).map((row) => row.bindings ?? {});

test('max and min over arrays and sets', () => {
  assert.deepEqual(bindings('x := max([1, 2, 3, 4])'), [{ x: 4 }]);
  assert.deepEqual(bindings('x := min([3, 2, 1, 4, 6, -7, 10])'), [{ x: -7 }]);
  assert.deepEqual(bindings('x := max({1, 2, 3, 4})'), [{ x: 4 }]);
  assert.deepEqual(bindings('x := min({1, 2, 3, 4})'), [{ x: 1 }]);
  assert.deepEqual(bindings('max([1, 2, 3], x)'), [{ x: 3 }]);
  assert.deepEqual(bindings('x := max([2.5, 2, 10])'), [{ x: 10 }]);
});

test('the total order decides across types', () => {
  assert.deepEqual(bindings('x := max([null, true, 1, "a"])'), [{ x: 'a' }]);
  assert.deepEqual(bindings('x := min([null, true, 1, "a"])'), [{ x: null }]);
  assert.deepEqual(bindings('x := max([{"a": 1}, [1, 2], "z"])'), [{ x: { a: 1 } }]);
  assert.deepEqual(bindings('x := min([[2], [1, 9], [1]])'), [{ x: [1] }]);
});

test('an empty array or set is undefined', () => {
  assert.deepEqual(bindings('x := max([])'), []);
  assert.deepEqual(bindings('x := min(set())'), []);
  assert.deepEqual(bindings('x := [max([])]'), []);
});

test('a wrong operand type is a builtin error', () => {
  const withInput = (query, input, strict = false) => rego({ query, input, strict });
  assert.equal(withInput('x := max(input)', '"abc"'), '[]');
  assert.throws(() => withInput('x := max(input)', '"abc"', true),
    /max: operand 1 must be one of \{array, set\} but got string/);
  assert.throws(() => withInput('x := min(input)', '{"a": 1}', true),
    /min: operand 1 must be one of \{array, set\} but got object/);
});
