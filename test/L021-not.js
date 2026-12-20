// L021-not: negation (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (opts) => JSON.parse(rego(opts)).map((row) => row.bindings ?? {});

test('false and undefined hold, true and defined do not', () => {
  assert.deepEqual(rows({ query: 'not false' }), [{}]);
  assert.deepEqual(rows({ query: 'not true' }), []);
  assert.deepEqual(rows({ query: 'not input.missing', input: '{}' }), [{}]);
  assert.deepEqual(rows({ query: 'not input.x', input: '{"x": 0}' }), []);
  assert.deepEqual(rows({ query: 'x := 1; not x == 2' }), [{ x: 1 }]);
  assert.deepEqual(rows({ query: 'x := 1; not x == 1' }), []);
});

test('what is lifted out is evaluated outside, in a query and in a module', () => {
  // A query keeps == a call: the undefined ref is lifted out, so the negation is undefined.
  assert.deepEqual(rows({ query: 'not input.missing == 1', input: '{}' }), []);
  // A module reads == as = first: the ref stays inside, undefined there, so the negation holds.
  const modules = ['package test\np if { not input.missing == 1 }'];
  assert.deepEqual(rows({ modules, query: 'data.test.p', input: '{}' }), [{}]);
  // Unification inside the negation binds nothing outside it.
  assert.deepEqual(rows({ query: 'not x = 1; x = 2' }), [{ x: 2 }]);
});

test('an unsafe variable in a negation is a compile error', () => {
  assert.throws(
    () => rego({ query: 'not x = 1' }),
    (e) => e.code === 'rego_unsafe_var_error' && e.message === 'var x is unsafe',
  );
});

test('a negated body or group where the module imports the keyword', () => {
  const modules = [`
package negation
import future.keywords
p if { not { input.a; input.b } }
q if { not { input.a and input.b } }
r if { not (input.a or input.b) }
`];
  assert.deepEqual(rows({ modules, query: 'data.negation = x', input: '{"a": true}' }), [{ x: { p: true, q: true } }]);
  assert.deepEqual(rows({ modules, query: 'data.negation = x', input: '{}' }), [{ x: { p: true, q: true, r: true } }]);
});

test('without the import, a set after not is a negated term', () => {
  assert.deepEqual(rows({ query: 'not {1, 2}' }), []);
  const modules = ['package test\np if { not (1 == 2) }'];
  assert.deepEqual(rows({ modules, query: 'data.test.p' }), [{}]);
});
