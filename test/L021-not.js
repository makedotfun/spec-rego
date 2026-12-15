// L021-not: Negation: `not expr`, undefined as true. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

test('a negated false or undefined holds, a negated true does not', () => {
  assert.equal(run('not false'), '[{"expressions":[{"text":"not false","value":true}]}]');
  assert.equal(run('not true'), '[]');
  assert.equal(run('not input.x', { input: '{}' }), '[{"expressions":[{"text":"not input.x","value":true}]}]');
  assert.equal(run('not 1 == 2'), '[{"expressions":[{"text":"not 1 == 2","value":true}]}]');
  assert.equal(run('not 1 < 2'), '[]');
});

test('a variable bound outside is seen inside, and nothing binds out', () => {
  assert.equal(
    run('x := 1; not x == 2'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},{"text":"not x == 2","value":true}]}]',
  );
  assert.equal(run('x := 1; not x == 1'), '[]');
});

test('an explicit body holds when it has no way to hold', () => {
  assert.equal(
    run('not { input.a; input.b }', { input: '{"a":true}' }),
    '[{"expressions":[{"text":"not { input.a; input.b }","value":true}]}]',
  );
  assert.equal(run('not { input.a; input.b }', { input: '{"a":true,"b":true}' }), '[]');
});

test('a not-body joins literals with and and or', () => {
  const modules = ['package negation\n\nimport future.keywords\n\n'
    + 'p if {\n  not {\n    input.a\n    input.b\n  }\n}\n\n'
    + 'q if {\n  not {\n    input.a and input.b\n  }\n}\n\n'
    + 'r if {\n  not (input.a or input.b)\n}\n'];
  assert.equal(
    run('data.negation = x', { modules, input: '{"a":true}' }),
    '[{"bindings":{"x":{"p":true,"q":true}},"expressions":[{"text":"data.negation = x","value":true}]}]',
  );
  assert.equal(run('not (input.a or input.b)', { input: '{}' }),
    '[{"expressions":[{"text":"not (input.a or input.b)","value":true}]}]');
  assert.equal(run('not { input.a or input.b }', { input: '{"b":true}' }), '[]');
});

test('a negated variable bound later in the body is rearranged, not unsafe', () => {
  const modules = ['package negation\n\nimport future.keywords.not\n\n'
    + 'p := a if {\n  not a = f(1)\n  a = f(2)\n}\n\nf(x) := x\n'];
  assert.equal(
    run('data.negation.p = x', { modules }),
    '[{"bindings":{"x":2},"expressions":[{"text":"data.negation.p = x","value":true}]}]',
  );
  assert.throws(() => run('not x == 1'), { code: 'rego_unsafe_var_error', message: 'var x is unsafe' });
});
