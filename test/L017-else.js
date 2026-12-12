// L017-else: `else` chains on complete rules and functions (DESIGN.md "Rules and documents"). A chain
// answers only when the definition before it gives nothing, link by link, and a conflict names the
// branch that gave the value.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":"data.test.p = x","value":true}]}]`;

test('a chain answers link by link, the first link that gives anything settling it', () => {
  const modules = ['package test\np := 1 if { input.n > 10 } else := 2 if { input.n > 5 } else := 3'];
  assert.equal(run(modules, 'data.test.p = x', { input: '{"n":20}' }), bound('1'));
  assert.equal(run(modules, 'data.test.p = x', { input: '{"n":7}' }), bound('2'));
  assert.equal(run(modules, 'data.test.p = x', { input: '{"n":1}' }), bound('3'));
  const bare = ['package test\np if { false } else if { false } else := "hello"'];
  assert.equal(run(bare, 'data.test.p = x'), bound('"hello"'));
});

test('an undefined head and a failed builtin give nothing, so the chain answers', () => {
  const head = ['package test\np := input.xs[5] if { true } else := 2'];
  assert.equal(run(head, 'data.test.p = x', { input: '{"xs":[1]}' }), bound('2'));
  const builtin = ['package test\np := 1 / 0 if { true } else := 2'];
  assert.equal(run(builtin, 'data.test.p = x'), bound('2'));
  assert.throws(
    () => run(builtin, 'data.test.p = x', { strict: true }),
    (err) => err.code === 'eval_builtin_error',
  );
});

test('a function chain reads the arguments its head bound', () => {
  const modules = ['package test\np := data.test.f(7)\nf(x) := "large" if { x > 10 } else := x + 2 if { x > 5 } else := "small"'];
  assert.equal(run(modules, 'data.test.p = x'), bound('9'));
  const patterns = ['package test\np := data.test.g([1, 9])\ng([a, b]) := a if { a > 10 } else := b'];
  assert.equal(run(patterns, 'data.test.p = x'), bound('9'));
});

test('a conflict names the branch that gave the value', () => {
  const modules = ['package test\np if { false }\nelse := true\np := false'];
  assert.throws(
    () => run(modules, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message === 'rule data.test.p produced conflicting values:\n'
        + '  true at module-0.rego:3\n  false at module-0.rego:4',
  );
});

test('a keyword heading a ref is no keyword, beside a chain or not', () => {
  const modules = [
    'package test\np if { else.foo == 3; default.foo == 3; true.foo == 3 }\n'
      + 'else.foo := 1 if { input.x == 1 } else := 3\n'
      + 'default.foo := 1 if { input.x == 1 } else := 3\n'
      + 'true.foo := 1 if { input.x == 1 } else := 3',
  ];
  assert.equal(run(modules, 'data.test.p = x', { input: '{"x":2}' }), bound('true'));
});
