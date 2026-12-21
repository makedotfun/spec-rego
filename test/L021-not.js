// L021-not: negation `not expr` (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.p = x', input = '{"a":1}') => rego({ modules, query, input });
const bound = (modules, query, input) => JSON.parse(run(modules, query, input)).map((row) => row.bindings?.x);

test('undefined or false inside holds, defined and true fails', () => {
  assert.deepEqual(bound(['package test\np if { not input.missing }']), [true]);
  assert.deepEqual(bound(['package test\np if { not input.a }']), []);
  assert.deepEqual(bound(['package test\np if { not false }']), [true]);
  assert.deepEqual(bound(['package test\np if { not true }']), []);
  assert.deepEqual(bound(['package test\np if { not input.a == 2 }']), [true]);
  assert.deepEqual(bound(['package test\np if { not input.a == 1 }']), []);
});

test('explicit body and group under future.keywords', () => {
  const modules = ['package test\nimport future.keywords\np if { not { input.a; input.b } }\nq if { not (input.a or input.b) }'];
  assert.deepEqual(bound(modules, 'data.test = x'), [{ p: true }]);
});
