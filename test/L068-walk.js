// L068-walk edge-case tests matching OPA v1.23.0 semantics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalList(query, extra = {}) {
  const rows = JSON.parse(rego({ query, ...extra }));
  return rows.map((r) => r.bindings ?? r.expressions[0].value);
}

test('walk traverses scalars, arrays, objects, sets, and empty containers', () => {
  assert.deepEqual(evalList('walk(42, x)'), [{ x: [[], 42] }]);
  assert.deepEqual(evalList('walk(null, x)'), [{ x: [[], null] }]);
  assert.deepEqual(evalList('walk([], x)'), [{ x: [[], []] }]);
  assert.deepEqual(evalList('walk({}, x)'), [{ x: [[], {}] }]);
  assert.deepEqual(evalList('walk(set(), x)'), [{ x: [[], []] }]);
  assert.deepEqual(
    evalList('[pair | walk({"a": [1, 2], "b": {"x"}}, pair)]'),
    [[
      [[], { a: [1, 2], b: ['x'] }],
      [['a'], [1, 2]],
      [['a', 0], 1],
      [['a', 1], 2],
      [['b'], ['x']],
      [['b', 'x'], 'x'],
    ]],
  );
});

test('walk supports output pattern matching and nested set elements', () => {
  const matches = evalList('walk({"a": {"k": 1}, "b": {"k": 2}}, [[top, "k"], val])');
  assert.deepEqual(matches, [
    { top: 'a', val: 1 },
    { top: 'b', val: 2 },
  ]);
  const setObj = evalList('walk({{"m": 7}}, [path, 7])');
  assert.deepEqual(setObj, [{ path: [{ m: 7 }, 'm'] }]);
});
