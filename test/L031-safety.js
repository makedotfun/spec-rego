// L031-safety: bodies reordered so every variable is bound before use, rego_unsafe_var_error
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.t.p = v', extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => row.bindings);
const body = (b, extra = {}) => run(
  [`package t\nq := {1, 2}\nf(a) := a + 1\np := x if { ${b} }`],
  'data.t.p = v',
  extra,
);

test('a use before its binding is reordered after it', () => {
  assert.deepEqual(body('x > 1; x = 2'), [{ v: 2 }]);
  assert.deepEqual(body('x = y; y = 1'), [{ v: 1 }]);
  assert.deepEqual(body('x > 1; q[x]'), [{ v: 2 }]);
  assert.deepEqual(body('x = f(y); y = 3'), [{ v: 4 }]);
  assert.deepEqual(body('count([1, 2], n); n > x; x = 1'), [{ v: 1 }]);
  assert.deepEqual(body('some x in [1, 2]; x > y; y = 1'), [{ v: 2 }]);
  assert.deepEqual(run(['package t\np if { every v in [1, 2] { v > y }; y = 0 }']), [{ v: true }]);
});

test('queries reorder too', () => {
  assert.deepEqual(run([], 'x > 1; x = 2'), [{ x: 2 }]);
  assert.deepEqual(run([], 'x = y; y = 1'), [{ x: 1, y: 1 }]);
});

test('unification binds against groundable terms, transitively', () => {
  assert.deepEqual(run([], '{"a": x, "b": 2} = {"b": y, "a": 1}'), [{ x: 1, y: 2 }]);
  assert.deepEqual(run([], '[x, y] = [y, 1]'), [{ x: 1, y: 1 }]);
});

test('a variable nothing binds is unsafe', () => {
  for (const b of ['x > 1', 'x = y', 'not x = 1', 'x in [1, 2]; x > 1', 'every v in [1] { v > y }']) {
    assert.throws(
      () => body(b),
      (err) => err.code === 'rego_unsafe_var_error',
      b,
    );
  }
});

test('negation binds nothing, but may follow the binding', () => {
  assert.deepEqual(run(['package t\nq := {1, 2}\np if { not q[x]; x = 3 }']), [{ v: true }]);
});
