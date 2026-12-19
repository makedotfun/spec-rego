// L046-sort: sort (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: a new array of the operand's
// elements in the total order of values (numbers by exact value, strings by code point, an object before a
// set), and a wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('sort over arrays and sets', () => {
  assert.deepEqual(bound('x := sort([4, 3, 2, 1])'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := sort({4, 3, 2, 1})'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := sort([])'), [[]]);
  assert.deepEqual(bound('x := sort(set())'), [[]]);
  assert.deepEqual(bound('sort([2, 1], x)'), [[1, 2]]);
  assert.deepEqual(bound('x := sort([3, 1, 3, 2])'), [[1, 2, 3, 3]]);
  assert.deepEqual(bound('x := sort(["b", "a", "c"])'), [['a', 'b', 'c']]);
});

test('values of all types sort by the total order', () => {
  assert.deepEqual(bound('x := sort([{}, [], "a", 1, true, null, false])'), [[null, false, true, 1, 'a', [], {}]]);
  assert.deepEqual(bound('x := sort([{1}, {"a": 1}])'), [[{ a: 1 }, [1]]]);
  assert.deepEqual(bound('x := sort([[1, 2], [1], [0, 9], []])'), [[[], [0, 9], [1], [1, 2]]]);
  assert.deepEqual(bound('x := sort([{"b": 1}, {"a": 9}, {"a": 1}])'), [[{ a: 1 }, { a: 9 }, { b: 1 }]]);
});

test('numbers sort by exact value and strings by code point', () => {
  assert.deepEqual(bound('x := sort([3.5, 3, 3.25, -2.5, 3.50, 1e0, 0.5])'), [[-2.5, 0.5, 1, 3, 3.25, 3.5, 3.5]]);
  const big = 'x := sort([123456789012345678901234567890, 123456789012345678901234567889])';
  assert.ok(rego({ query: big }).includes('[123456789012345678901234567889,123456789012345678901234567890]'));
  assert.deepEqual(bound('x := sort(["😀", "\\ue000", "z"])'), [['z', '\ue000', '😀']]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := sort(input.v)', '{"v":"hi"}', 'sort: operand 1 must be one of {array, set} but got string'],
    ['x := sort(input.v)', '{"v":{}}', 'sort: operand 1 must be one of {array, set} but got object'],
    ['x := sort(input.v)', '{"v":null}', 'sort: operand 1 must be one of {array, set} but got null'],
  ];
  for (const [query, input, message] of cases) {
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code: 'eval_type_error', message });
  }
});
