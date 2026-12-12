// L021-not: negation, undefined or false inside as true outside.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });

test('not of an undefined or false expression holds, of a true one does not', () => {
  const modules = ['package test\np if { not input.a }\nq if { not true = false }\nr if { not true = true }\ns if { not false }'];
  assert.equal(run(modules, 'data.test.p = x'), '[{"bindings":{"x":true},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  assert.equal(run(modules, 'data.test.q = x'), '[{"bindings":{"x":true},"expressions":[{"text":"data.test.q = x","value":true}]}]');
  assert.equal(run(modules, 'data.test.r = x'), '[]');
  assert.equal(run(modules, 'data.test.s = x'), '[{"bindings":{"x":true},"expressions":[{"text":"data.test.s = x","value":true}]}]');
  assert.equal(run(modules, 'data.test.p = x', { input: '{"a":1}' }), '[]');
  assert.equal(run(modules, 'data.test.p = x', { input: '{"a":false}' }),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.test.p = x","value":true}]}]');
});

test('not binds nothing and reads variables bound outside', () => {
  const modules = ['package test\nq contains "v1"\np := y if { y := "v0"; not data.test.q[y] }'];
  assert.equal(run(modules, 'data.test.p = x'),
    '[{"bindings":{"x":"v0"},"expressions":[{"text":"data.test.p = x","value":true}]}]');
});

test('not holds when its expression is undefined', () => {
  const modules = ['package test\np if { not input.x = 1 }'];
  assert.equal(run(modules, 'data.test.p = x', { input: '{}' }),
    '[{"bindings":{"x":true},"expressions":[{"text":"data.test.p = x","value":true}]}]');
  assert.equal(run(modules, 'data.test.p = x', { input: '{"x":1}' }), '[]');
});
