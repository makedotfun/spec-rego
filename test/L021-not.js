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
