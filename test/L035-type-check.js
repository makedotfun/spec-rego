// L035-type-check: undefined functions, calls against builtin declarations and inferred rule and
// function types, and refs into a type that cannot hold them, all as rego_type_error.

import assert from 'node:assert/strict';
import test from 'node:test';

import { rego } from '../src/index.js';

function typeError(modules, query) {
  try {
    rego({ modules, query });
  } catch (err) {
    assert.equal(err.code, 'rego_type_error');
    return err.message;
  }
  assert.fail(`expected a type error for ${query}`);
}

test('an undefined function is a type error', () => {
  assert.equal(typeError([], 'x := nosuchfn(1)'), 'undefined function nosuchfn');
  assert.equal(typeError(['package test\np := 1'], 'x := data.test.nosuch(1)'),
    'undefined function data.test.nosuch');
});

test('a builtin argument against its declaration', () => {
  assert.equal(typeError([], 'x := 1 + "a"'), 'plus: invalid argument(s)');
  assert.equal(typeError([], 'x := concat(",", [1, 2])'), 'concat: invalid argument(s)');
  assert.equal(typeError([], 'count([1], "a")'), 'count: invalid argument(s)');
});

test('rule and function result types are inferred', () => {
  assert.equal(typeError(['package test\np := "a"\nq := p + 1'], 'x := data.test.q'),
    'plus: invalid argument(s)');
  assert.equal(typeError(['package test\nf(x) := "a"\nq := f(1) + 1'], 'x := data.test.q'),
    'plus: invalid argument(s)');
  assert.equal(typeError(['package test\np := {"a": "s"}\nq := p.a + 1'], 'x := data.test.q'),
    'plus: invalid argument(s)');
});

test('a function parameter takes the type its body requires', () => {
  assert.equal(typeError(['package test\nf(x) := x + 1'], 'x := data.test.f("a")'),
    'data.test.f: invalid argument(s)');
});

test('a ref into a known type that cannot hold it', () => {
  assert.equal(typeError([], 'x := [1, 2][5]'), 'undefined ref: [1, 2][5]');
  assert.equal(typeError([], 'x := {"a": 1}.b'), 'undefined ref: {"a": 1}.b');
});

test('what cannot be known is not an error', () => {
  assert.match(rego({ query: 'x := input + 1', input: '1' }), /"x":2/);
  assert.match(rego({
    modules: ['package test\np := "a" if { input.x }\np := 1 if { input.y }\nq := p + 1'],
    query: 'x := data.test.q',
    input: '{"y":true}',
  }), /"x":2/);
  assert.match(rego({ query: 'x := {1, 2} - {1}' }), /"x":\[2\]/);
});
