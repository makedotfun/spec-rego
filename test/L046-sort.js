// L046-sort: sort (DESIGN.md "Leaves"). An array or a set becomes an array in OPA's total order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('sort over arrays and sets', () => {
  assert.deepEqual(value('sort([4, 3, 2, 1])'), [1, 2, 3, 4]);
  assert.deepEqual(value('sort({1, 2, 3, 4})'), [1, 2, 3, 4]);
  assert.deepEqual(value('sort([])'), []);
  assert.deepEqual(value('sort(set())'), []);
  assert.deepEqual(value('sort(["b", "a", "c"])'), ['a', 'b', 'c']);
  assert.deepEqual(value('sort([3.5, 3, 3.25, -2.5, 1e0, 0.5])'), [-2.5, 0.5, 1, 3, 3.25, 3.5]);
});

test('sort follows the total order across types', () => {
  assert.deepEqual(value('sort([{}, [], "a", 1, true, null, false])'), [null, false, true, 1, 'a', [], {}]);
  assert.deepEqual(value('sort([{1}, {"a": 1}])'), [{ a: 1 }, [1]]);
  assert.deepEqual(value('sort([[2], [1, 2], [1]])'), [[1], [1, 2], [2]]);
});

test('a wrong operand type is the operand type error in strict mode', () => {
  assert.throws(
    () => rego({ modules: [], query: 'x := sort(input)', input: '"a"', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'sort: operand 1 must be one of {set, array} but got string',
  );
  assert.equal(rego({ modules: [], query: 'x := sort(input)', input: '"a"' }), '[]');
});
