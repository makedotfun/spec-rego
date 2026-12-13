// L021-not: negation holds exactly when the inner expression yields nothing, and binds nothing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('undefined and false inside a negation hold; a value does not', () => {
  assert.equal(run(['package test\np if { not input.missing }'], 'x := data.test.p'), bound('x := data.test.p', 'true'));
  assert.equal(run(['package test\np if { not false }'], 'x := data.test.p'), bound('x := data.test.p', 'true'));
  assert.equal(run(['package test\np if { not true }'], 'x := data.test.p'), '[]');
  assert.equal(run(['package test\np if { not 1 = 2 }'], 'x := data.test.p'), bound('x := data.test.p', 'true'));
  assert.equal(run(['package test\np if { not 1 = 1 }'], 'x := data.test.p'), '[]');
});

test('a call inside a negation is decided by its result', () => {
  const modules = ['package test\np if { not count(input.xs) > 2 }'];
  assert.equal(run(modules, 'x := data.test.p', { input: '{"xs":[1]}' }), bound('x := data.test.p', 'true'));
  assert.equal(run(modules, 'x := data.test.p', { input: '{"xs":[1,2,3]}' }), '[]');
});
