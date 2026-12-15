// L021-not: negation `not expr` and `not { body }` (DESIGN.md "Evaluation"). Expected outcomes are OPA
// v1.23.0's: a negated literal holds exactly when what it negates is undefined or false.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });
const bindings = (query, opts) => JSON.parse(run(query, opts)).map((row) => JSON.stringify(row.bindings ?? {}));
const pOf = (body) => [`package test\n\np if {\n\t${body}\n}\n`];
const pBindings = (body, opts = {}) => bindings('data.test.p = x', { modules: pOf(body), ...opts });

function throwsWith(fn, code, message) {
  assert.throws(fn, (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('undefined and false are true under not; every other value holds', () => {
  assert.deepEqual(pBindings('not input.x', { input: '{}' }), ['{"x":true}']);
  assert.deepEqual(pBindings('not input.x', { input: '{"x":false}' }), ['{"x":true}']);
  assert.deepEqual(pBindings('not input.x', { input: '{"x":1}' }), []);
  assert.deepEqual(pBindings('not input.x', { input: '{"x":0}' }), []);
  assert.deepEqual(pBindings('not input.x', { input: '{"x":null}' }), []);
  assert.deepEqual(pBindings('not input.x', { input: '{"x":""}' }), []);
  assert.deepEqual(bindings('not false'), ['{}']);
  assert.deepEqual(bindings('not true'), []);
  assert.deepEqual(bindings('not 0'), []);
  assert.deepEqual(bindings('not null'), []);
});

test('a negated call: equality, comparison, a function false or undefined', () => {
  assert.equal(
    run('not true = false'),
    '[{"expressions":[{"text":"not true = false","value":true}]}]',
  );
  assert.deepEqual(bindings('not true = true'), []);
  assert.deepEqual(bindings('x := 1; not x = 2'), ['{"x":1}']);
  assert.deepEqual(bindings('x := 1; not x = 1'), []);
  assert.deepEqual(bindings('x := 2; not x < 1'), ['{"x":2}']);
  assert.deepEqual(bindings('x := 0; not x < 1'), []);
  const modules = ['package test\n\nf(x) := false if { x == 1 }\n\ng(x) := 1 if { x == 1 }\n'];
  assert.deepEqual(bindings('data.test.p = x', {
    modules: [...modules, 'package test\n\np if { not f(1) }\n'],
  }), ['{"x":true}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: [...modules, 'package test\n\np if { not g(2) }\n'],
  }), ['{"x":true}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: [...modules, 'package test\n\np if { not g(1) }\n'],
  }), []);
});

test('a bound variable in a negated ref, and a partial set', () => {
  const generated = 'package generated\n\nq contains v if {\n\tv := "v1"\n}\n\nq contains v if {\n\tv := "v2"\n}\n';
  const withQ = (body) => bindings('data.test.p = x', { modules: [generated, ...pOf(body)] });
  assert.deepEqual(withQ('not data.generated.q.v0'), ['{"x":true}']);
  assert.deepEqual(withQ('not data.generated.q.v2'), []);
  assert.deepEqual(withQ('y := "v0"; not data.generated.q[y]'), ['{"x":true}']);
  assert.deepEqual(withQ('y := "v1"; not data.generated.q[y]'), []);
});

test('the explicit body: every literal of it, locals of its own', () => {
  assert.deepEqual(pBindings('not { input.a; input.b }', { input: '{"a":1}' }), ['{"x":true}']);
  assert.deepEqual(pBindings('not { input.a; input.b }', { input: '{"a":1,"b":2}' }), []);
  assert.deepEqual(pBindings('not { input.a; input.b }', { input: '{"a":false,"b":2}' }), ['{"x":true}']);
  assert.deepEqual(pBindings('not { x := input.a; x == 2 }', { input: '{"a":1}' }), ['{"x":true}']);
  assert.deepEqual(pBindings('not { x := input.a; x == 2 }', { input: '{"a":2}' }), []);
});

test('bindings made inside the negation do not escape', () => {
  assert.deepEqual(bindings('not input.x; y := 1', { input: '{}' }), ['{"y":1}']);
  assert.deepEqual(bindings('x := 1; not { x == 2 }; y := x', { input: '{}' }), ['{"x":1,"y":1}']);
});

test('a variable only the negation would bind is unsafe', () => {
  throwsWith(() => run('not x = 1'), 'rego_unsafe_var_error', 'var x is unsafe');
  throwsWith(
    () => run('data.test.p = x', { modules: pOf('not data.q[x]') }),
    'rego_unsafe_var_error',
    'var x is unsafe',
  );
});

test('what not may not negate is a parse error', () => {
  for (const query of ['not not input.x', 'not some x', 'not {}']) {
    assert.throws(() => run(query, { input: '{}' }), (err) => err.code === 'rego_parse_error');
  }
});
