// L021-not: negation, `not expr` with undefined as true (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (opts) => JSON.parse(rego(opts)).length;

test('not holds exactly when the expression has no solution', () => {
  assert.equal(rows({ query: 'not false' }), 1);
  assert.equal(rows({ query: 'not true' }), 0);
  assert.equal(rows({ query: 'not 1 = 2' }), 1);
  assert.equal(rows({ query: 'not 1 = 1' }), 0);
  assert.equal(rows({ query: 'not input.missing' }), 1);
  assert.equal(rows({ query: 'not input.a', input: '{"a": 1}' }), 0);
  assert.equal(rows({ query: 'not input.a', input: '{"a": false}' }), 1);
  assert.equal(rows({ query: 'not count([1]) = 2' }), 1);
  assert.equal(rows({ query: 'not 1 in [2]' }), 1);
  assert.equal(rows({ query: 'not 1 in [1]' }), 0);
});

test('not binds nothing of its own and sees the bindings around it', () => {
  assert.equal(rows({ query: 'x := 1; not x = 2' }), 1);
  assert.equal(rows({ query: 'x := 1; not x = 1' }), 0);
  const out = JSON.parse(rego({ query: 'not input.missing = 1' }));
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].bindings ?? {}, {});
});

test('not { … } and not (…) are a body or group only with the keyword import', () => {
  const mod = (imp) => [`package t\n${imp}\np if { not { input.a; input.b } }\nq if { not (input.a or input.b) }`];
  const withImport = JSON.parse(rego({
    modules: mod('import future.keywords'), query: 'data.t = x', input: '{}',
  }));
  assert.deepEqual(withImport[0].bindings.x, { p: true, q: true });
  const both = JSON.parse(rego({
    modules: mod('import future.keywords'), query: 'data.t = x', input: '{"a": 1, "b": 2}',
  }));
  assert.deepEqual(both[0].bindings.x, {});
  // Without the import, `{1, 2}` is a set term: a defined value, so the negation fails.
  assert.equal(rows({ query: 'not {1, 2}' }), 0);
});
