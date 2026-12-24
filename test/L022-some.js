// L022-some: `some x, y` declared locals (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

test('declared locals are bound by what follows', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = 2; z = 3'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some x; x = [1, 2][_]'), ['{"x":1}', '{"x":2}']);
});

test('a declared local shadows the outer name', () => {
  const modules = ['package test\n\np := x if {\n\tx := 1\n\tq\n}\n\nq if {\n\tsome x\n\tx = 2\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules }), ['{"x":1}']);
});

test('some in still reads patterns, not only variables', () => {
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some {"a": a} in [{"a": 1}, {"b": 2}]'), ['{"a":1}']);
  assert.deepEqual(bindings('some "a", v in {"a": 1, "b": 2}'), ['{"v":1}']);
  assert.deepEqual(bindings('some k, v in ["a", "b"]'), ['{"k":0,"v":"a"}', '{"k":1,"v":"b"}']);
});

test('declaration errors', () => {
  assert.throws(() => rego({ query: 'some 1' }), /expected variable/);
  assert.throws(() => rego({ query: 'some x, [a]' }), /expected variable/);
  assert.throws(() => rego({ query: 'some x; x := 1' }), /var x declared above/);
  assert.throws(() => rego({ query: 'some x' }), /declared var x unused/);
});
