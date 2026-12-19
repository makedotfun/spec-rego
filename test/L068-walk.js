import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
test('walk relation', () => {
  assert.deepEqual(bound('x := [p | walk([1, [2]], [p, _])]'), [[[], [0], [1], [1, 0]]]);
  assert.deepEqual(bound('x := [v | walk({"b": 1, "a": 2}, [_, v])]'), [[{ a: 2, b: 1 }, 2, 1]]);
  assert.deepEqual(bound('x := [v | walk({{1, 2, 3}}, [_, v])]'), [[[[1, 2, 3]], [1, 2, 3], 1, 2, 3]]);
  assert.deepEqual(bound('x := [v | walk(1, [_, v])]'), [[1]]);
  assert.deepEqual(bound('x := {p: v | walk({"a": [10, 20]}, [p, v]); count(p) == 2}'),
    [{ '["a",0]': 10, '["a",1]': 20 }]);
  // Bound path/value unify against generated pairs; set elements are path segments.
  assert.deepEqual(bound('x := [v | walk({"a": [10, 20], "b": 3}, [["a", 1], v])]'), [[20]]);
  assert.deepEqual(bound('x := [p | walk({{1, 2}}, [p, 2])]'), [[[[1, 2], 2]]]);
  assert.deepEqual(bound('x := [v | walk(null, [_, v])]'), [[null]]);
});
