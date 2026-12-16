// L046-sort: sort (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: the operand's
// elements as an array in the total order, duplicates kept, empty sorts to empty.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, strict = false) => rego({ query, strict });
const bindings = (query, strict) => JSON.parse(run(query, strict)).map((row) => row.bindings ?? {});

test('sort over arrays and sets', () => {
  assert.deepEqual(bindings('x := sort([4, 3, 2, 1])'), [{ x: [1, 2, 3, 4] }]);
  assert.deepEqual(bindings('x := sort({1, 2, 3, 4})'), [{ x: [1, 2, 3, 4] }]);
  assert.deepEqual(bindings('sort([3, 1, 2], x)'), [{ x: [1, 2, 3] }]);
  assert.deepEqual(bindings('x := sort([2, 1, 2, 1])'), [{ x: [1, 1, 2, 2] }]);
  assert.deepEqual(bindings('x := sort(["b", "a", "c"])'), [{ x: ['a', 'b', 'c'] }]);
  assert.deepEqual(bindings('x := sort([2.5, 2, 10, -1])'), [{ x: [-1, 2, 2.5, 10] }]);
});

test('the total order decides across types', () => {
  assert.deepEqual(bindings('x := sort([{}, [], "a", 1, true, null, false])'),
    [{ x: [null, false, true, 1, 'a', [], {}] }]);
  assert.deepEqual(bindings('x := sort([{1}, {"a": 1}])'), [{ x: [{ a: 1 }, [1]] }]);
  assert.deepEqual(bindings('x := sort([[2], [1, 9], [1]])'), [{ x: [[1], [1, 9], [2]] }]);
});

test('an empty array or set sorts to the empty array', () => {
  assert.deepEqual(bindings('x := sort([])'), [{ x: [] }]);
  assert.deepEqual(bindings('x := sort(set())'), [{ x: [] }]);
});

test('a wrong operand type is a builtin error', () => {
  const withInput = (query, input, strict = false) => rego({ query, input, strict });
  assert.equal(withInput('x := sort(input)', '"abc"'), '[]');
  assert.throws(() => withInput('x := sort(input)', '"abc"', true),
    /sort: operand 1 must be one of \{array, set\} but got string/);
  assert.throws(() => withInput('x := sort(input)', '{"a": 1}', true),
    /sort: operand 1 must be one of \{array, set\} but got object/);
});
