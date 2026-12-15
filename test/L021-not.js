// L021-not: negation `not expr`, undefined as true (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, modules = [], input = '{"a":1}') => rego({ query, modules, input });
const holds = (query, modules, input) => JSON.parse(run(query, modules, input)).length === 1;

test('a defined expression does not hold negated, an undefined one does', () => {
  assert.equal(holds('not input.a'), false);
  assert.equal(holds('not input.b'), true);
  assert.equal(holds('not true = true'), false);
  assert.equal(holds('not true = false'), true);
  assert.equal(holds('x := 1; not x = 2'), true);
  assert.equal(holds('x := 1; not x = 1'), false);
});

test('negation binds nothing and reads the bindings around it', () => {
  const mod = 'package test\np := y if { y := "v0"; not data.test.q[y] }\nq contains x if { data.b[x] = v }';
  assert.equal(rego({ query: 'data.test.p = x', modules: [mod], data: '{"b":{"v1":1}}' }),
    '[{"bindings":{"x":"v0"},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  assert.throws(() => run('not x = 1'),
    (err) => err.name === 'RegoError' && err.code === 'rego_unsafe_var_error');
});

test('a negated body or group where the keyword is imported', () => {
  const mod = [
    'package negation',
    'import future.keywords',
    'p if { not { input.a; input.b } }',
    'q if { not { input.a and input.b } }',
    'r if { not (input.a or input.b) }',
  ].join('\n');
  assert.equal(rego({ query: 'data.negation = x', modules: [mod], input: '{"a":1}' }),
    '[{"bindings":{"x":{"p":true,"q":true}},"expressions":[{"text":"data.negation = x","value":true}]}]');
  const notOnly = 'package negation\nimport future.keywords.not\np if { not { input.b; input.c } }';
  assert.equal(holds('data.negation.p = x', [notOnly]), true);
});

test('without the import, braces and parentheses keep their term reading', () => {
  assert.equal(holds('not {1, 2}'), false);
  assert.equal(holds('not (input.a)'), false);
  assert.equal(holds('not (input.b)'), true);
});

test('with modifiers apply to the negated expression', () => {
  const mod = 'package test\np := 1 if { not input.b with input as {"b": 2} }';
  assert.equal(holds('data.test.p = x', [mod]), false);
});
