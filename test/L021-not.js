// L021-not: Negation: `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: a negated literal holds once when its expression has no solution, undefined
// counts as no solution, and nothing bound inside it is visible after it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (body, { imports = '', input = '{"a":true,"b":false}', strict } = {}) => {
  const modules = [`package test\n${imports}\np if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};

test('not over values, undefined and calls', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not 0'), []);
  assert.deepEqual(run('not null'), []);
  assert.deepEqual(run('not input.missing'), [true]);
  assert.deepEqual(run('not input.a'), []);
  assert.deepEqual(run('not 1 == 2'), [true]);
  assert.deepEqual(run('not count([1]) == 1'), []);
  assert.deepEqual(run('not 3 in [1, 2]'), [true]);
});

test('the keyword import evaluates the whole expression inside the negation', () => {
  assert.deepEqual(run('not count(input.missing) > 0'), []);
  assert.deepEqual(run('not count(input.missing) > 0', { imports: 'import future.keywords.not' }), [true]);
  assert.deepEqual(run('not 1 / 0 > 0', { imports: 'import future.keywords.not' }), [true]);
  assert.throws(
    () => run('not 1 / 0 > 0', { imports: 'import future.keywords.not', strict: true }),
    (err) => err.code === 'eval_builtin_error',
  );
});

test('not over an explicit body and a group, with the keyword imported', () => {
  const imports = 'import future.keywords.not';
  assert.deepEqual(run('not { input.a; input.b }', { imports }), [true]);
  assert.deepEqual(run('not { input.a }', { imports }), []);
  assert.deepEqual(run('not (input.b)', { imports }), [true]);
  assert.deepEqual(run('not { not { false } }', { imports }), []);
  assert.deepEqual(run('not { some x in [1, 2]; x == 3 }', { imports }), [true]);
  assert.deepEqual(run('not { input.a } with input.a as false', { imports }), [true]);
  assert.deepEqual(run('not {1, 2}'), []);
});

test('bindings inside a negation do not escape it', () => {
  const modules = ['package test\np := x if { not x = 1; x = 2 }'];
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = x' })).map((r) => r.bindings.x), [2]);
  assert.throws(() => run('not x = 1'), (err) => err.code === 'rego_unsafe_var_error');
  assert.throws(() => run('not x := 1'), (err) => err.code === 'rego_compile_error');
});
