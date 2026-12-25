// L022-some: `some x, y` declared locals (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

test('declarations bind nothing; the body binds them', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = 2; z = 3'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('x = 1; some y; y = x + 1'), ['{"x":1,"y":2}']);
});

test('a declared variable is bound by iterating a ref that names it', () => {
  const input = '{"foos":[2,1,0]}';
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input }), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; input.foos[foo] == foo', { input }), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; foo < input.foos[foo]', { input }), ['{"foo":0}']);
  assert.deepEqual(bindings('some foo; foo != input.foos[foo]', { input }), ['{"foo":0}', '{"foo":2}']);
  const modules = ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input }), ['{"x":1}']);
  const negative = ['package test\n\np if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: negative, input: '{"foos":["foo"]}' }), []);
});

test('some-in patterns are handed over, not read as declarations', () => {
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3, 4]]'), ['{"a":1,"b":2}', '{"a":3,"b":4}']);
  assert.deepEqual(bindings('some "foo", x in {"foo": 9}'), ['{"x":9}']);
  assert.deepEqual(bindings('some x in [1, 2]'), ['{"x":1}', '{"x":2}']);
});

test('declaration errors', () => {
  assert.throws(() => rego({ query: 'some x; some x; x = 1' }), /var x declared above/);
  assert.throws(() => rego({ query: 'some x, x; x = 1' }), /var x declared above/);
  assert.throws(() => rego({ query: 'some x' }), /declared var x unused/);
  assert.throws(() => rego({ query: 'x := 1; some x; x == 1' }), /var x assigned above/);
  assert.throws(() => rego({ query: 'some x; x := 1' }), /var x declared above/);
  assert.throws(() => rego({ query: 'some 1' }), /expected variable/);
  assert.throws(() => rego({ query: 'some [a]; a = 1' }), /expected variable/);
});
