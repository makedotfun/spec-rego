// L046-sort: sort (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: an array or a set
// becomes an array of its elements in OPA's total order (null < boolean < number < string < array
// < object < set), duplicates kept; any other operand is the eval_type_error below (fatal only
// under strict builtin errors).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));

test('sort of arrays and sets', () => {
  assert.deepEqual(run('sort([4, 3, 2, 1]) = x')[0].bindings, { x: [1, 2, 3, 4] });
  assert.deepEqual(run('sort({4, 3, 2, 1}) = x')[0].bindings, { x: [1, 2, 3, 4] });
  assert.deepEqual(run('sort([]) = x')[0].bindings, { x: [] });
  assert.deepEqual(run('sort([2, 1, 2, 1]) = x')[0].bindings, { x: [1, 1, 2, 2] });
  // Every type at once, in OPA's order; an object sorts before a set.
  assert.deepEqual(
    run('sort([{1}, {"a": 1}, [], "a", 1, true, null, false]) = x')[0].bindings,
    { x: [null, false, true, 1, 'a', [], { a: 1 }, [1]] },
  );
  // Nested values compare element by element; numbers compare exactly.
  assert.deepEqual(run('sort([[2], [1, 9], [1]]) = x')[0].bindings, { x: [[1], [1, 9], [2]] });
  assert.deepEqual(run('sort([3.5, 3.25, -2.5, 0.5]) = x')[0].bindings, { x: [-2.5, 0.5, 3.25, 3.5] });
  // Strings compare by code point, as Go compares UTF-8 bytes: U+E000 before U+10000.
  assert.deepEqual(run('sort(["\\u{10000}", "\\ue000"]) = x')[0].bindings, { x: ['\ue000', '\u{10000}'] });
});

test('sort of a wrong operand', () => {
  // Not strict: the call is undefined, so the query has no row.
  // Through input, so the type checker cannot refuse the call before it runs.
  assert.deepEqual(run('sort(input.v) = x', { input: '{"v": 5}' }), []);
  assert.deepEqual(run('sort(input.v) = x', { input: '{"v": {"a": 1}}' }), []);
  // Strict: OPA's eval_type_error, letter for letter.
  for (const [input, type] of [['{"v": 5}', 'number'], ['{"v": "s"}', 'string'], ['{"v": null}', 'null']]) {
    assert.throws(() => run('sort(input.v) = x', { input, strict: true }), (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(err.message, `sort: operand 1 must be one of {array, set} but got ${type}`);
      return true;
    });
  }
});
