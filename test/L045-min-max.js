// L045-min-max: max, min over arrays and sets (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// the extreme element under the total order of values, undefined (not an error) for an empty collection,
// and a wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('max and min over arrays and sets', () => {
  assert.deepEqual(bound('x := max([1, 2, 3, 4])'), [4]);
  assert.deepEqual(bound('x := max({1, 2, 3, 4})'), [4]);
  assert.deepEqual(bound('x := min([1, 2, 3, 4])'), [1]);
  assert.deepEqual(bound('x := min({1, 2, 3, 4})'), [1]);
  assert.deepEqual(bound('x := min([3, 2, 1, 4, 6, -7, 10])'), [-7]);
  assert.deepEqual(bound('x := min([1, 2, 1, 3, 4])'), [1]);
  assert.deepEqual(bound('max([1, 2, 3], x)'), [3]);
  assert.deepEqual(bound('x := max([3, 3.5, 3.25, 3.4999])'), [3.5]);
  assert.deepEqual(bound('x := min([3, 3.5, 2.75, 2.7499])'), [2.7499]);
});

test('elements of any type order by the total order of values', () => {
  assert.deepEqual(bound('x := max([1, "a", null, true])'), ['a']);
  assert.deepEqual(bound('x := min([1, "a", null, true])'), [null]);
  assert.deepEqual(bound('x := max([false, true])'), [true]);
  assert.deepEqual(bound('x := min(["b", "a", "c"])'), ['a']);
  assert.deepEqual(bound('x := max([[1, 2], [1, 3], [2]])'), [[2]]);
  assert.deepEqual(bound('x := min([{"a": 1}, {"a": 0}])'), [{ a: 0 }]);
  assert.deepEqual(bound('x := max([{1}, {"a": 1}])'), [[1]]);
});

test('an empty array or set is undefined, in strict mode too', () => {
  for (const query of ['x := max([])', 'x := max(set())', 'x := min([])', 'x := min(set())']) {
    assert.deepEqual(bound(query), []);
    assert.deepEqual(bound(query, { strict: true }), []);
  }
  assert.deepEqual(bound('x := [max([])]'), []);
  assert.deepEqual(bound('x := {"a": min([])}'), []);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := max(input.v)', '{"v":{}}', 'max: operand 1 must be one of {array, set} but got object'],
    ['x := min(input.v)', '{"v":"hi"}', 'min: operand 1 must be one of {array, set} but got string'],
    ['x := max(input.v)', '{"v":5}', 'max: operand 1 must be one of {array, set} but got number'],
  ];
  for (const [query, input, message] of cases) {
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code: 'eval_type_error', message });
  }
});
