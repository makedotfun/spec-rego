// L035-type-check: the type checker (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: argument types against the catalogue's declarations, rule and
// function result types inferred from the rules, undefined functions and refs,
// and the safety stage's unsafe variables in OPA's order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function errorOf(modules, query, code, message) {
  assert.throws(() => rego({ modules, query }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

function ok(modules, query) {
  assert.doesNotThrow(() => rego({ modules, query }));
}

test('builtin arguments against their declarations', () => {
  errorOf(['package test\n\np := count(1)'], 'data.test.p', 'rego_type_error', 'count: invalid argument(s)');
  errorOf(['package test\n\np := 1 + "a"'], 'data.test.p', 'rego_type_error', 'plus: invalid argument(s)');
  errorOf(['package test\n\np if { x = 1; x = "a" }'], 'data.test.p', 'rego_type_error', 'match error');
  ok(['package test\n\np := count([1, 2])'], 'data.test.p');
  // A nested `==` only checks: it neither binds nor match-errors.
  ok(['package test\n\nq := null\n\np := q == 1'], 'data.test.p');
  // An extent holding a function directly is no collection; its parent still is.
  errorOf(['package test\n\nq := [1]\n\nf(x) := x'], 'count(data.test)', 'rego_type_error', 'count: invalid argument(s)');
  ok(['package test\n\nq := [1]\n\nf(x) := x'], 'count(data)');
});

test('undefined functions, arity, and function references', () => {
  errorOf(['package test\n\np := nosuch(1)'], 'data.test.p', 'rego_type_error', 'undefined function nosuch');
  errorOf(['package test\n\np := count()'], 'data.test.p', 'rego_type_error', 'count: arity mismatch');
  errorOf(['package test\n\nf(x) := x\n\np := f(1, 2, 3)'], 'data.test.p', 'rego_type_error', 'function data.test.f has arity 1, got 3 arguments');
  errorOf(['package test\n\nf(x) := x\n\np := data.test.f'], 'data.test.p', 'rego_type_error', 'function data.test.f used as reference, not called');
  errorOf(['package test\n\nf(x, y) := x\n\np := f(1)'], 'data.test.p', 'rego_type_error', 'function data.test.f has arity 2, got 1 argument');
  // An output argument belongs to a statement call alone; nested, it is an arity error.
  errorOf(['package test\n\nf(x) := x\n\np := f(1, 2)'], 'data.test.p', 'rego_type_error', 'function data.test.f has arity 1, got 2 arguments');
  ok(['package test\n\nf(x) := x\n\np if { f(1, x); x == 1 }'], 'data.test.p');
});

test('rule and function result types', () => {
  errorOf(['package test\n\nq := "a"\n\np := q + 1'], 'data.test.p', 'rego_type_error', 'plus: invalid argument(s)');
  errorOf(['package test\n\nf(x) := x + 1\n\np := f("a")'], 'data.test.p', 'rego_type_error', 'data.test.f: invalid argument(s)');
  ok(['package test\n\nf(x) := x + 1\n\np := f(1)'], 'data.test.p');
});

test('undefined refs carry the full ref text', () => {
  errorOf(['package test\n\nq := {"a": 1}\n\np := q.b'], 'data.test.p', 'rego_type_error', 'undefined ref: data.test.q.b');
  errorOf(['package test\n\nq := [1, 2]\n\np := q[5]'], 'data.test.p', 'rego_type_error', 'undefined ref: data.test.q[5]');
  ok(['package test\n\nq := {"a": 1}\n\np := q.a'], 'data.test.p');
});

test('unsafe variables in OPA order', () => {
  errorOf(['package test\n\np if { x = y }'], 'data.test.p', 'rego_unsafe_var_error', 'var x is unsafe');
  errorOf(['package test\n\np if { not x = 1 }'], 'data.test.p', 'rego_unsafe_var_error', 'var x is unsafe');
  ok(['package test\n\np if { x = 1; x = 1 }'], 'data.test.p');
  // A pattern a mismatched shape leaves unbound binds nothing, but a variable another
  // literal produces is safe: only y is unsafe here.
  errorOf(['package test\n\np if { [x, y] := [1]; x = 1 }'], 'data.test.p', 'rego_unsafe_var_error', 'var y is unsafe');
  // A variable facing a composite whose variables are unsafe binds nothing.
  errorOf(['package test\n\np if { [x, [y]] = [[y], 2] }'], 'data.test.p', 'rego_unsafe_var_error', 'var x is unsafe');
  // An eq call as an assign's right side is an unsafe expression; with x produced
  // elsewhere the expression itself is reported.
  errorOf(['package test\n\np if { x := eq(1, 1); x = 1 }'], 'data.test.p', 'rego_unsafe_var_error', 'expression is unsafe');
  // An every body is checked check-only: no match or argument error inside it.
  ok(['package test\n\np if { every v in [1, 2] { count(v) > 0 } }'], 'data.test.p');
});

test('declarations refusals precede the later stages', () => {
  errorOf(['package test\n\np if { not x := 1 }'], 'data.test.p', 'rego_compile_error', 'cannot assign vars inside negated expression');
  errorOf(['package test\n\np if { x = 1; x := 2 }'], 'data.test.p', 'rego_compile_error', 'var x referenced above');
  // The locals stage refuses the target before the undefined function inside it.
  errorOf(['package test\n\np if { f(1) := 1 }'], 'data.test.p', 'rego_compile_error', 'cannot assign to call');
  // The locals stage's refusals stand in source order.
  errorOf(['package test\n\np if { f(1) := 1; input := 2 }'], 'data.test.p', 'rego_compile_error', 'cannot assign to call');
});
