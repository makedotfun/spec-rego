// L046-sort: sort (DESIGN.md "Builtins", "Where OPA v1.23.0 decides"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0].expressions[0].value;

test('an array sorts by the total order, duplicates kept', () => {
  assert.deepEqual(value('sort([3, 1, 2, 1])'), [1, 1, 2, 3]);
  assert.deepEqual(value('sort([])'), []);
  assert.deepEqual(value('sort([[2], [1, 9], [1]])'), [[1], [1, 9], [2]]);
  assert.deepEqual(value('sort([{"b": 1}, {"a": 9}, {"a": 1}])'), [{ a: 1 }, { a: 9 }, { b: 1 }]);
});

test('a set sorts to its elements as an array', () => {
  assert.deepEqual(value('sort({3, 1, 2})'), [1, 2, 3]);
  assert.deepEqual(value('sort(set())'), []);
  assert.deepEqual(value('sort({[1, 2], [1], {1}})'), [[1], [1, 2], [1]]);
});

test('types order null, boolean, number, string, array, object, set', () => {
  assert.deepEqual(value('sort(["a", 1, true, null, [1], {"a": 1}, {1}])'), [null, true, 1, 'a', [1], { a: 1 }, [1]]);
});

test('a wrongly typed operand is undefined, and an error when strict', () => {
  assert.equal(run('sort(input.s) = x', { input: '{"s": "abc"}' }), '[]');
  assert.throws(() => run('sort(input.n) = x', { input: '{"n": 1}', strict: true }), (err) => {
    assert.deepEqual([err.name, err.code], ['RegoError', 'eval_type_error']);
    return true;
  });
});
