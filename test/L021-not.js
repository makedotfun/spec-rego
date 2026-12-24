// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":true,"xs":[1,2]}';
const value = (module, query = 'data.t') =>
  JSON.parse(rego({ modules: [module], query, input }))[0]?.expressions[0].value;

test('not holds exactly when the expression is undefined or false', () => {
  assert.deepEqual(value('package t\np if { not false }'), { p: true });
  assert.deepEqual(value('package t\np if { not true }'), {});
  assert.deepEqual(value('package t\np if { not input.missing }'), { p: true });
  assert.deepEqual(value('package t\np if { not input.a }'), {});
  assert.throws(() => rego({ modules: ['package t\np if { not input.xs[_] = 3 }'], query: 'data.t', input }), /unsafe/);
});

test('not reads = and :=, and a negated set or parenthesised term', () => {
  assert.deepEqual(value('package t\np if { not 1 = 2 }'), { p: true });
  assert.deepEqual(value('package t\np if { not {1, 2} }'), {});
  assert.deepEqual(value('package t\np if { not (input.b) }'), { p: true });
  assert.throws(
    () => rego({ modules: ['package t\np if { not x := 1 }'], query: 'data.t', input }),
    /cannot assign vars inside negated expression/,
  );
});

test('not { … } and not (…) where the module enables them', () => {
  const head = 'package t\nimport future.keywords\n';
  assert.deepEqual(value(`${head}p if { not { input.a; input.b } }`), { p: true });
  assert.deepEqual(value(`${head}p if { not { input.a and input.b } }`), { p: true });
  assert.deepEqual(value(`${head}p if { not (input.a or input.b) }`), {});
  assert.deepEqual(value(`${head}p if { not { x := input.xs[_]; x = 3 } }`), { p: true });
});

test('not in a query, and with a with modifier', () => {
  assert.equal(value('package t\np := 1', 'not input.missing'), true);
  assert.deepEqual(value('package t\np if { not input.a with input as {"a": false} }'), { p: true });
});
