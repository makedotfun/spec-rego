// L021-not: negation `not expr` (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input = '{}') => rego({ query, input });
const holds = (query, input) => JSON.parse(run(query, input)).length === 1;

test('undefined as true, defined as false', () => {
  assert.equal(holds('not input.x'), true);
  assert.equal(holds('not input.x', '{"x":1}'), false);
  assert.equal(holds('not input.x', '{"x":false}'), true);
  assert.equal(holds('not false'), true);
  assert.equal(holds('not true'), false);
  assert.equal(holds('not 1 == 2'), true);
  assert.equal(holds('not 1 == 1'), false);
  assert.equal(holds('not 1 = 2'), true);
  assert.equal(holds('not count([1, 2]) == 3'), true);
  assert.equal(holds('not 3 in [1, 2]'), true);
  assert.equal(holds('not 1 in [1, 2]'), false);
});

test('bindings around the negation are seen, none escape it', () => {
  assert.equal(holds('x := 1; not input.a[x]', '{"a":[0]}'), true);
  assert.equal(holds('x := 0; not input.a[x]', '{"a":[0]}'), false);
});

test('a set or parenthesised term after not', () => {
  assert.equal(holds('not {1, 2} == {2}'), true);
  assert.equal(holds('not {1, 2} == {1, 2}'), false);
  assert.equal(holds('not (1 == 2)'), true);
  assert.equal(holds('not (1 == 1)'), false);
});

test('not { … } and not (…) where the module enables them', () => {
  const modules = ['package t\nimport future.keywords\n'
    + 'p if { not { input.a; input.b } }\n'
    + 'q if { not (input.a or input.b) }\n'];
  const out = rego({ modules, query: 'data.t = x', input: '{}' });
  assert.deepEqual(JSON.parse(out)[0].bindings.x, { p: true, q: true });
});

test('what is taken out of the expression runs outside it', () => {
  // A query keeps `==` a call, so its undefined ref is taken out and the literal is undefined.
  assert.equal(holds('not input.missing == 1'), false);
  // `=` keeps the ref in place, undefined inside the negation, which then holds.
  assert.equal(holds('not input.missing = 1'), true);
  // In a module `==` is read as `=` first, so the negation holds there too.
  const modules = ['package t\np if { not input.missing == 1 }'];
  assert.equal(JSON.parse(rego({ modules, query: 'data.t.p = x', input: '{}' })).length, 1);
});

test('parse and compile errors', () => {
  for (const query of ['not some x', 'not every x in [1] { x == 1 }', 'not not input.x']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
  assert.throws(() => run('not x := 1'),
    (err) => err.code === 'rego_compile_error'
      && err.message === 'cannot assign vars inside negated expression');
});
