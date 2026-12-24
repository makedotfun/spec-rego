// L021-not: negation, `not expr` (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

test('false and undefined hold, true fails', () => {
  assert.deepEqual(bindings('not false'), ['{}']);
  assert.deepEqual(bindings('not true'), []);
  assert.deepEqual(bindings('not input.x', { input: '{}' }), ['{}']);
  assert.deepEqual(bindings('not input.x', { input: '{"x": 1}' }), []);
  assert.deepEqual(bindings('not true = false'), ['{}']);
  assert.deepEqual(bindings('not true = true'), []);
});

test('negation over refs and membership', () => {
  assert.deepEqual(bindings('not 1 in [2]'), ['{}']);
  assert.deepEqual(bindings('not 1 in [1]'), []);
  const modules = ['package test\n\np := y if {\n\ty := "v0"\n\tnot data.test.q[y]\n}\n\nq contains x if {\n\tdata.b[x] = v\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, data: '{"b": {"v1": 1}}' }), ['{"x":"v0"}']);
});

test('explicit body under the keyword import', () => {
  const modules = ['package test\n\nimport future.keywords.not\n\np if {\n\tnot {\n\t\tinput.a\n\t\tinput.b\n\t}\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"a": true}' }), ['{"x":true}']);
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"a": true, "b": true}' }), []);
});

test('assigning inside a negation is a compile error', () => {
  assert.throws(() => rego({ query: 'not x := 1' }), /cannot assign vars inside negated expression/);
});
