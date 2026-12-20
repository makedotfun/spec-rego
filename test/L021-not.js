// L021-not: negation holds exactly when the expression has no solution.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const holds = '[{"bindings":{"x":true},"expressions":[{"text":"data.t.p = x","value":true}]}]';

test('undefined and false expressions make the negation hold', () => {
  assert.equal(run(['package t\np if { not input.missing }'], 'data.t.p = x', { input: '{}' }), holds);
  assert.equal(run(['package t\np if { not false }'], 'data.t.p = x'), holds);
  assert.equal(run(['package t\np if { not input.a }'], 'data.t.p = x', { input: '{"a":true}' }), '[]');
});

test('a negated call is decided by its result, not by being a call', () => {
  const mod = ['package t\np if { not startswith(input.a, "x") }'];
  assert.equal(run(mod, 'data.t.p = x', { input: '{"a":"yz"}' }), holds);
  assert.equal(run(mod, 'data.t.p = x', { input: '{"a":"xyz"}' }), '[]');
});

test('explicit body under the keyword import, set term without it', () => {
  const body = ['package t\nimport future.keywords\np if { not { input.a; input.b } }'];
  assert.equal(run(body, 'data.t.p = x', { input: '{"a":true}' }), holds);
  assert.equal(run(body, 'data.t.p = x', { input: '{"a":true,"b":true}' }), '[]');
  assert.equal(run(['package t\np if { not {1, 2} == {1, 2} }'], 'data.t.p = x'), '[]');
});
