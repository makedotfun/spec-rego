// L035-type-check: the type checker (DESIGN.md "Compile stages"). Arguments against builtin
// declarations, rule and function result types, undefined functions, rego_type_error. Only a
// clear clash of ground types is an error; `any` — an input, a data document, an unknown ref —
// never errors. Comparisons are not type errors (total ordering), partial rules widen to `any`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const typeError = (message) => (err) => err.code === 'rego_type_error' && err.message === message;

test('a builtin call against its declaration: count, upper, plus', () => {
  assert.equal(run(['package test\np := count("ab")'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  assert.equal(run(['package test\np := count([1, 2, 3])'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":3}]}]');
  assert.throws(() => run(['package test\np := count(1)'], 'data.test.p'), typeError('count: invalid argument(s)'));
  assert.throws(() => run(['package test\np := upper(1)'], 'data.test.p'), typeError('upper: invalid argument(s)'));
  assert.throws(
    () => run(['package test\np := x + y if { x := 1; y := "a" }'], 'data.test.p'),
    typeError('plus: invalid argument(s)'),
  );
  assert.equal(run(['package test\np := x + y if { x := 1; y := 2 }'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":3}]}]');
});

test('comparisons are not type errors: total ordering lets any two values compare', () => {
  assert.equal(run(['package test\np := 1 < "a"'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
  assert.equal(run(['package test\np := 1 == "a"'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":false}]}]');
});

test('undefined functions, in a rule and in a query', () => {
  assert.throws(() => run(['package test\np := nosuch(1)'], 'data.test.p'), typeError('undefined function nosuch'));
  assert.throws(() => run(['package test\np := 1'], 'nosuch(1)'), typeError('undefined function nosuch'));
  assert.throws(() => run(['package test\np := x(1) if { x := 1 }'], 'data.test.p'), typeError('undefined function x'));
});

test('arity: a user function and a builtin, in a rule and in a query', () => {
  const one = ['package test\nf(x) := x + 1\np := f(1, 2)'];
  assert.throws(() => run(one, 'data.test.p'), typeError('function data.test.f has arity 1, got 2 arguments'));
  assert.throws(() => run(['package test\nf(x) := x + 1'], 'data.test.f(1, 2, 3)'), typeError('data.test.f: arity mismatch'));
  assert.throws(() => run(['package test\np := upper("a", "b")'], 'data.test.p'), typeError('upper: arity mismatch'));
  const two = ['package test\nf(x, y) := x + y\np := f(1)'];
  assert.throws(() => run(two, 'data.test.p'), typeError('function data.test.f has arity 2, got 1 argument'));
});

test('a complete rule called as a function has arity 0, outside the output allowance', () => {
  assert.throws(() => run(['package test\np := 1\nq := p(1)'], 'data.test.q'), typeError('function data.test.p has arity 0, got 1 argument'));
  assert.throws(() => run(['package test\np := 1'], 'x := data.test.p(1)'), typeError('function data.test.p has arity 0, got 1 argument'));
});

test('function parameter inference: a call site narrows through the body', () => {
  const countFn = ['package test\nf(x) := count(x)\np := f(1)'];
  assert.throws(() => run(countFn, 'data.test.p'), typeError('data.test.f: invalid argument(s)'));
  assert.equal(run(['package test\nf(x) := count(x)\np := f("a")'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  const plusFn = ['package test\nf(x) := x + 1\np := f("a")'];
  assert.throws(() => run(plusFn, 'data.test.p'), typeError('data.test.f: invalid argument(s)'));
  const twoArgs = ['package test\nf(x, y) := x + y\np := f(1, "a")'];
  assert.throws(() => run(twoArgs, 'data.test.p'), typeError('data.test.f: invalid argument(s)'));
  const chained = ['package test\nf(x) := x + 1\ng(y) := f(y)\np := g("a")'];
  assert.throws(() => run(chained, 'data.test.p'), typeError('data.test.g: invalid argument(s)'));
});

test('function result inference: a call site sees the callee result type', () => {
  const num = ['package test\nf(x) := 1\np := count(f(1))'];
  assert.throws(() => run(num, 'data.test.p'), typeError('count: invalid argument(s)'));
  assert.equal(run(['package test\nf(x) := "a"\np := count(f(1))'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
  const joined = ['package test\nf(x) := "a" if { x > 0 }\nf(x) := 1 if { x <= 0 }\np := count(f(1))'];
  assert.equal(run(joined, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
});

test('unify is a match error when ground types clearly clash', () => {
  assert.throws(
    () => run(['package test\np := 1 if { x := 1; y := "a"; x = y }'], 'data.test.p'),
    typeError('match error'),
  );
  assert.throws(() => run(['package test\np := x if { x := 1; 1 = "a" }'], 'data.test.p'), typeError('match error'));
  assert.throws(() => run(['package test\np := x if { x := 1; x == "a" }'], 'data.test.p'), typeError('match error'));
  assert.equal(run(['package test\np := x if { x := 1; x = 1 }'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":1}]}]');
});

test('ref types: a known document navigates to its type', () => {
  assert.throws(
    () => run(['package test\np := count(x.a) if { x := {"a": 1} }'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
  assert.throws(
    () => run(['package test\nq := 1\np := count(data.test.q)'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
  assert.throws(
    () => run(['package test\np := count({"a": 1}.a)'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
  assert.throws(
    () => run(['package test\np := count(p.b) if { p := {"a": 1} }'], 'data.test.p'),
    typeError('undefined ref: p.b'),
  );
});

test('some/every bind their domain element type', () => {
  assert.throws(
    () => run(['package test\np := x if { some v in [1, 2]; x := count(v) }'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
  assert.equal(
    run(['package test\np := x if { some v in ["a", "b"]; x := count(v) }'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":1}]}]',
  );
});

test('a function used as a reference, not called', () => {
  assert.throws(() => run(['package test\nf(x) := x\np := f'], 'data.test.p'), typeError('function data.test.f used as reference, not called'));
  assert.throws(() => run(['package test\nf(x) := x\np := [f]'], 'data.test.p'), typeError('function data.test.f used as reference, not called'));
  assert.throws(
    () => run(['package test\nf(x) := x\np := upper(f)'], 'data.test.p'),
    typeError('upper: invalid argument(s)'),
  );
  assert.throws(
    () => run(['package test\nf(x) := x\np := count(f)'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
});

test('conservative: dynamic values never error', () => {
  assert.equal(run(['package test\np := count(input)'], 'data.test.p', { input: '"ab"' }), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  assert.equal(run(['package test\np := count(input)'], 'data.test.p'), '[]');
  assert.equal(run(['package test\np := {1, "a"}'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":[1,"a"]}]}]');
  assert.equal(run(['package test\np := count({1, "a"})'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  assert.equal(run(['package test\np := x + 1 if { x := input }'], 'data.test.p', { input: '1' }), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
});

test('an else chain pins a parameter only when every branch does', () => {
  const bothCount = ['package test\nf(x) := count(x) if { true } else := count(x) if { true }\np := f(1)'];
  assert.throws(() => run(bothCount, 'data.test.p'), typeError('data.test.f: invalid argument(s)'));
  const oneCount = ['package test\nf(x) := count(x) if { true } else := 0 if { true }\np := f(1)'];
  assert.equal(run(oneCount, 'data.test.p'), '[]');
  const condOnly = ['package test\nf(x) := x + 1 if { x > 0 }\np := f("a")'];
  assert.equal(run(condOnly, 'data.test.p'), '[]');
});

test('a variable type is set by its first constraint, later ones only verify', () => {
  assert.throws(
    () => run(['package test\np := count(x) if { x := 1 }'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
  assert.equal(run(['package test\np := count(x) if { x := "ab" }'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  assert.throws(
    () => run(['package test\np := x if { x := 1; count(x) }'], 'data.test.p'),
    typeError('count: invalid argument(s)'),
  );
});
