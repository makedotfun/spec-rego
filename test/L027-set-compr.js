// L027-set-compr: set comprehensions. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, data = '{}') => JSON.parse(rego({ query, data })).map((row) => row.bindings ?? {});

test('elements once each, in OPA order', () => {
  assert.deepEqual(bindings('x = {v | v = [3, 1, 2, 1][_]}'), [{ x: [1, 2, 3] }]);
  assert.deepEqual(bindings('x = {v | v = data.a[_]; v > 1}', '{"a":[1,2,3,4]}'), [{ x: [2, 3, 4] }]);
  assert.deepEqual(bindings('x = {v | v = [1, 2][_]; v > 5}'), [{ x: [] }]);
});

test('closure: outer variables seen, inner bindings do not escape', () => {
  assert.deepEqual(bindings('y = 2; x = {[y, v] | v = [1, 2][_]}'), [{ x: [[2, 1], [2, 2]], y: 2 }]);
  assert.deepEqual(bindings('x = {v | v = [1, 2][_]}; v = 9'), [{ v: 9, x: [1, 2] }]);
  assert.deepEqual(bindings('x = {v | v = {"b": 2, "a": 1}[k]}'), [{ x: [1, 2] }]);
});
