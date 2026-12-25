// L021-not: negation. `not expr` holds once when the expression is false or undefined, and fails when
// it has a solution; bindings made inside it do not escape, and an explicit body under the keyword
// import is negated as a whole.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('false and undefined hold, true and defined fail', () => {
  const modules = ['package t\np if { not false }\nq if { not true }\nr if { not input.missing }\ns if { not input.a }'];
  assert.equal(run(modules, 'x := data.t.p', { input: '{"a":1}' }), bound('x := data.t.p', 'true'));
  assert.equal(run(modules, 'x := data.t.q', { input: '{"a":1}' }), '[]');
  assert.equal(run(modules, 'x := data.t.r', { input: '{"a":1}' }), bound('x := data.t.r', 'true'));
  assert.equal(run(modules, 'x := data.t.s', { input: '{"a":1}' }), '[]');
});

test('negated calls and unification', () => {
  const modules = ['package t\np if { not 1 = 2 }\nq if { not 1 == 1 }\nr if { not count([1]) = 2 }'];
  assert.equal(run(modules, 'x := data.t.p'), bound('x := data.t.p', 'true'));
  assert.equal(run(modules, 'x := data.t.q'), '[]');
  assert.equal(run(modules, 'x := data.t.r'), bound('x := data.t.r', 'true'));
});

test('a variable bound outside is read inside, and nothing binds out of the negation', () => {
  const modules = ['package t\np contains x if { x := input.a[_]; not x = 2 }'];
  assert.equal(run(modules, 'x := data.t.p', { input: '{"a":[1,2,3]}' }), bound('x := data.t.p', '[1,3]'));
});

test('explicit body and group under the keyword import', () => {
  const modules = ['package t\nimport future.keywords\np if { not { input.a; input.b } }\nq if { not (input.a or input.b) }'];
  assert.equal(run(modules, 'x := data.t.p', { input: '{"a":true}' }), bound('x := data.t.p', 'true'));
  assert.equal(run(modules, 'x := data.t.p', { input: '{"a":true,"b":true}' }), '[]');
  assert.equal(run(modules, 'x := data.t.q', { input: '{}' }), bound('x := data.t.q', 'true'));
  assert.equal(run(modules, 'x := data.t.q', { input: '{"b":true}' }), '[]');
});

test('negation in the query', () => {
  assert.equal(run([], 'not 1 = 2'), '[{"expressions":[{"text":"not 1 = 2","value":true}]}]');
  assert.equal(run([], 'not 1 = 1'), '[]');
});
