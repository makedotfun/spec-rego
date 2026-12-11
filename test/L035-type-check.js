// L035-type-check: undefined functions, calls against builtin declarations and inferred rule and
// function types, and refs into a type that cannot hold them, all as rego_type_error.

import assert from 'node:assert/strict';
import test from 'node:test';

import { rego } from '../src/index.js';

function noTypeError(args) {
  try {
    rego(args);
  } catch (err) {
    assert.notEqual(err.code, 'rego_type_error', err.message);
  }
}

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
  assert.match(rego({ query: 'x := count({1, 2})' }), /"x":2/);
});

test('a union member that indexes cleanly suffices', () => {
  assert.match(rego({
    modules: ['package test\np := {"a": 1} if { input.x }\np := "s" if { input.y }\nq := p.a'],
    query: 'x := data.test.q',
    input: '{"x":true}',
  }), /"x":1/);
  assert.equal(typeError(
    ['package test\np := "s" if { input.x }\np := 1 if { input.y }\nq := p.a'],
    'x := data.test.q',
  ), 'undefined ref: data.test.p.a');
});

test('iteration keys and partial-set elements keep their types', () => {
  noTypeError({
    modules: ['package test\np := count(k) if { some k, v in {"abc": 1} }'],
    query: 'x := data.test.p',
  });
  noTypeError({
    modules: ['package test\np contains "abc"\nq := count(p["abc"])'],
    query: 'x := data.test.q',
  });
});

test('an overloaded or guarded function parameter is not restricted', () => {
  noTypeError({
    modules: ['package test\nf(t) := count(t) if { is_string(t) }\n'
      + 'f(t) := t + 1 if { is_number(t) }\nq := f(1)\nr := f("abc")'],
    query: 'x := data.test.q',
  });
  assert.equal(typeError(['package test\nf(t) := t + 1\nq := f("s")'],
    'x := data.test.q'), 'data.test.f: invalid argument(s)');
});

test('options-object fields may be omitted', () => {
  noTypeError({ query: 'x := json.marshal_with_options(1, {})' });
  assert.equal(typeError([], 'x := json.marshal_with_options(1, {"indent": 1})'),
    'json.marshal_with_options: invalid argument(s)');
});
