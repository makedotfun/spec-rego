// L021-not: Negation: `not expr`, undefined as true. Expected outcomes are OPA v1.23.0's: a negated literal
// holds when the literal under it is undefined or false, binds nothing, and lets an inner error out.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const holds = (text) => `[{\"expressions\":[{\"text\":${JSON.stringify(text)},\"value\":true}]}]`;

test('not of a constant: only false is negated to true', () => {
  assert.equal(run('not false'), holds('not false'));
  assert.equal(run('not true'), '[]');
  assert.equal(run('not 0'), '[]');
  assert.equal(run('not null'), '[]');
  assert.equal(run('not ""'), '[]');
});

test('not of an undefined or false ref holds, of a defined one does not', () => {
  assert.equal(run('not input.x', { input: '{}' }), holds('not input.x'));
  assert.equal(run('not input.x', { input: '{"x":false}' }), holds('not input.x'));
  assert.equal(run('not input.x', { input: '{"x":0}' }), '[]');
  assert.equal(run('not input.x.y', { input: '{"x":1}' }), holds('not input.x.y'));
});

test('not of a unification or a comparison', () => {
  assert.equal(run('not true = false'), holds('not true = false'));
  assert.equal(run('not true = true'), '[]');
  assert.equal(run('not 1 == 2'), holds('not 1 == 2'));
  assert.equal(run('not 1 == 1'), '[]');
  assert.equal(run('x := 1; not x = 2'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true},{"text":"not x = 2","value":true}]}]');
  assert.equal(run('x := 1; not x = 1'), '[]');
});

test('a variable bound before the negation is read inside it', () => {
  const modules = ['package t\np := y if {\n\ty := "v0"\n\tnot data.t.q[y]\n}\n\nq contains x if {\n\tdata.b[x] = v\n}'];
  const data = '{"b":{"v1":"hello","v2":"goodbye"}}';
  assert.equal(run('data.t.p = x', { modules, data }),
    '[{"bindings":{"x":"v0"},"expressions":[{"text":"data.t.p = x","value":true}]}]');
  const hit = ['package t\np := y if {\n\ty := "v1"\n\tnot data.t.q[y]\n}\n\nq contains x if {\n\tdata.b[x] = v\n}'];
  assert.equal(run('data.t.p = x', { modules: hit, data }), '[]');
});

test('an undefined rule under not holds; a conflicting one is an error', () => {
  const undef = ['package t\np if { not data.t.q }\nq if { false }'];
  assert.equal(run('data.t.p', { modules: undef }), holds('data.t.p'));
  const conflict = ['package t\np if { not data.t.q }\nq := 1\nq := 2'];
  assert.throws(() => run('data.t.p', { modules: conflict }), (err) => {
    assert.equal(err.code, 'eval_conflict_error');
    return true;
  });
});

test('with modifiers apply inside the negation', () => {
  assert.equal(run('not input.x with input as {}'), holds('not input.x with input as {}'));
  assert.equal(run('not input.x with input as {"x": 1}'), '[]');
});

test('not needs an expression after it', () => {
  for (const query of ['not', 'not not true', 'not some x']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error');
  }
});
