// L022-some: `some x, y` declares locals for the rest of the body (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => JSON.parse(rego({ query, ...extra }));
const bindings = (query, extra = {}) => run(query, extra).map((row) => JSON.stringify(row.bindings ?? {}));

test('declared locals bound by a later reference', () => {
  const input = '{"xs": ["a", "b"]}';
  assert.deepEqual(bindings('some i; input.xs[i]', { input }), ['{"i":0}', '{"i":1}']);
  assert.deepEqual(bindings('some i, v; v = input.xs[i]', { input }), ['{"i":0,"v":"a"}', '{"i":1,"v":"b"}']);
});

test('a declared local tested against a reference it indexes', () => {
  const input = '{"foos": {"a": "a", "b": "c"}}';
  assert.deepEqual(bindings('some foo; foo == input.foos[foo]', { input }), ['{"foo":"a"}']);
});

test('in rules', () => {
  const modules = ['package t\n\np contains i if {\n\tsome i\n\t[10, 20][i]\n}\n'];
  assert.deepEqual(bindings('data.t.p = r', { modules }), ['{"r":[0,1]}']);
  const shadow = ['package t\n\nx := 7\n\np contains x if {\n\tsome x\n\t[1, 2][x]\n}\n'];
  assert.deepEqual(bindings('data.t.p = r', { modules: shadow }), ['{"r":[0,1]}']);
});
