// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (body, { imports = '', input = '{"a":true,"b":false}', data } = {}) => {
  const modules = [`package test\n${imports}p if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, data })).map((row) => row.bindings.x);
};

test('a false or undefined expression makes the negation hold, a solution makes it fail', () => {
  assert.deepEqual(run('not false'), [true]);
  assert.deepEqual(run('not true'), []);
  assert.deepEqual(run('not input.missing'), [true]);
  assert.deepEqual(run('not input.a'), []);
  assert.deepEqual(run('not input.b'), [true]);
  assert.deepEqual(run('not 1 == 2'), [true]);
  assert.deepEqual(run('not 1 == 1'), []);
  assert.deepEqual(run('not input.missing = 1'), [true]);
  assert.deepEqual(run('not {1, 2}'), []);
  assert.deepEqual(run('not (1 == 2)'), [true]);
});

test('not over an explicit body and a group, where the keyword is imported', () => {
  const imports = 'import future.keywords.not\n';
  assert.deepEqual(run('not { input.a; input.b }', { imports }), [true]);
  assert.deepEqual(run('not { input.a; input.a }', { imports }), []);
  assert.deepEqual(run('not { not { false } }', { imports }), []);
  assert.deepEqual(run('not (input.b or input.missing)', { imports: 'import future.keywords\n' }), [true]);
  assert.deepEqual(run('not (input.a or input.b)', { imports: 'import future.keywords\n' }), []);
  assert.throws(() => run('not { input.a; input.b }'), (err) => err.code === 'rego_parse_error');
});

test('a with modifier and an and chain after a negated body', () => {
  const imports = 'import future.keywords\n';
  assert.deepEqual(run('not { input.a } with input as {"a":false}', { imports }), [true]);
  assert.deepEqual(run('not { input.a } with input as {"a":true}', { imports }), []);
  assert.deepEqual(run('not { input.b } and input.a', { imports }), [true]);
});

test('errors inside the negation still raise', () => {
  assert.throws(() => run('not x := 1'), (err) => err.code === 'rego_compile_error'
    && err.message === 'cannot assign vars inside negated expression');
  assert.throws(() => rego({ query: 'not 1 / 0 == 1', strict: true }),
    (err) => err.code === 'eval_builtin_error');
  assert.deepEqual(JSON.parse(rego({ query: 'not 1 / 0 == 1' })), []);
});
