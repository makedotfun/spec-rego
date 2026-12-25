// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, as in examples/L021-not.json.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const p = (module, data) => JSON.parse(rego({ modules: [module], query: 'data.test.p = x', data }))
  .map((row) => row.bindings?.x);

test('constants and undefined refs', () => {
  assert.deepEqual(p('package test\np if { not true = false }\n'), [true]);
  assert.deepEqual(p('package test\np if { not true = true }\n'), []);
  assert.deepEqual(p('package test\np if { not false }\n'), [true]);
  assert.deepEqual(p('package test\np if { not data.missing }\n', '{}'), [true]);
  assert.deepEqual(p('package test\np if { not data.a[[0]] }\n', '{"a":[1,2,3,4]}'), [true]);
  assert.deepEqual(p('package test\np if { not data.a[{"b": "c"}] }\n', '{"a":[1,2,3,4]}'), [true]);
});

test('negated calls and membership', () => {
  assert.equal(rego({ query: 'not 1 in [2]' }),
    '[{"expressions":[{"text":"not 1 in [2]","value":true}]}]');
  assert.equal(rego({ query: 'not 1 in [1]' }), '[]');
  assert.deepEqual(p('package test\np if { not count([1]) = 2 }\n'), [true]);
  assert.deepEqual(p('package test\np if { not count([1]) = 1 }\n'), []);
});

test('bindings around the negation, none from inside it', () => {
  const module = (y) => `package test\np := y if { y := "${y}"; not data.test.q[y] }\n`
    + 'q contains x if { data.b[x] = v }\n';
  const data = '{"b":{"v1":"hello","v2":"goodbye"}}';
  assert.deepEqual(p(module('v0'), data), ['v0']);
  assert.deepEqual(p(module('v1'), data), []);
});

test('explicit body and group under future.keywords', () => {
  const module = 'package test\nimport future.keywords\n'
    + 'p if { not { input.a; input.b } }\n'
    + 'q if { not { input.a and input.b } }\n'
    + 'r if { not (input.a or input.b) }\n';
  const out = JSON.parse(rego({ modules: [module], query: 'data.test = x', input: '{"a":true}' }));
  assert.deepEqual(out.map((row) => row.bindings?.x), [{ p: true, q: true }]);
});

test('parse errors', () => {
  for (const query of ['not', 'not some x', 'not every x in [1] { x = 1 }', 'not not true']) {
    assert.throws(() => rego({ query }),
      (err) => err.name === 'RegoError' && err.code === 'rego_parse_error', query);
  }
});
