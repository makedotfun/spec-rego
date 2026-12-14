// L035-type-check: the type checker (DESIGN.md "types" stage). Arguments against builtin
// declarations and inferred function types, undefined functions, shadowed calls, match errors,
// undefined references, and functions used as references — in OPA's order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const typeErr = (message) => (err) => err.code === 'rego_type_error' && err.message === message;
const compileErr = (message) => (err) => err.code === 'rego_compile_error' && err.message === message;

test('undefined functions in modules and in the query', () => {
  assert.throws(
    () => run(['package test\np := data.test.nope(1)'], 'data.test.p'),
    typeErr('undefined function data.test.nope'),
  );
  assert.throws(
    () => run(['package test\np := 1'], 'data.test.nope(1)'),
    typeErr('undefined function data.test.nope'),
  );
  // A bare name in a query is not rewritten to the package, so it stays bare.
  assert.throws(
    () => run(['package test\np := 1'], 'nope(1)'),
    typeErr('undefined function nope'),
  );
  // An import alias prints as the path it resolves to.
  const lib = ['package lib\nf(x) := x + 1', 'package test\nimport data.lib.f\np := f(1)'];
  assert.equal(run(lib, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  assert.throws(
    () => run(['package test\nimport data.lib.g\np := g(1)'], 'data.test.p'),
    typeErr('undefined function data.lib.g'),
  );
});

test('undefined functions the modules stage misses: rule heads and variable segments', () => {
  // A call in a rule head key or value.
  assert.throws(
    () => run(['package test\np[data.test.nope(1)] := 1'], 'data.test.p'),
    typeErr('undefined function data.test.nope'),
  );
  assert.throws(
    () => run(['package test\np := data.test.nope(1)'], 'data.test.p'),
    typeErr('undefined function data.test.nope'),
  );
  // A call whose function reference has a variable segment (in another package, so the modules
  // stage's recursion check does not fire first — that pre-existing gap is documented, not L035's).
  // The segment variable is bound by `=`, so it is undefined, not shadowed (`:=` would shadow it).
  assert.throws(
    () => run(['package test\np := y if { x = "f"; y := data.lib[x](1) }'], 'data.test.p'),
    typeErr('undefined function data.lib[x]'),
  );
  assert.throws(
    () => run(['package test\np := 1'], 'x = "f"; data.test[x](1)'),
    typeErr('undefined function data.test[x]'),
  );
});

test('shadowed calls name the function and are a compile error', () => {
  assert.throws(
    () => run(['package test\np := y if { g := 1; y := g(1) }'], 'data.test.p'),
    compileErr('called function g shadowed'),
  );
  assert.throws(
    () => run(['package test\np := y if { g := data.test.f; y := g(1) }\nf(x) := x'], 'data.test.p'),
    compileErr('called function g shadowed'),
  );
  // A variable segment of the function reference bound by `:=` shadows the whole call.
  assert.throws(
    () => run(['package test\np := y if { x := 1; y := data.lib[x](1) }'], 'data.test.p'),
    compileErr('called function data.lib[x] shadowed'),
  );
});

test('builtin argument types, through variables, rules, and function results', () => {
  assert.throws(
    () => run(['package test\np := count(1)'], 'data.test.p'),
    typeErr('count: invalid argument(s)'),
  );
  assert.throws(
    () => run(['package test\np := y if { x := 1; y := count(x) }'], 'data.test.p'),
    typeErr('count: invalid argument(s)'),
  );
  // A call with a bad argument has result type `any`, so no error cascades out of it.
  assert.throws(
    () => run(['package test\np := upper(count(1))'], 'data.test.p'),
    typeErr('count: invalid argument(s)'),
  );
  // A wrong-typed variable output argument errors.
  assert.throws(
    () => run(['package test\np := y if { x := "s"; count([1], x); y := 1 }'], 'data.test.p'),
    typeErr('count: invalid argument(s)'),
  );
  // `in` never errors (its declaration is `(any, any)`).
  assert.equal(
    run(['package test\np := 1 in [1, 2]'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":true}]}]',
  );
  // A valid program compiles and evaluates.
  assert.equal(
    run(['package test\np := count([1, 2, 3])'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":3}]}]',
  );
});

test('function argument types are inferred per definition', () => {
  // A parameter constrained by the body binds to its type at the call site.
  assert.throws(
    () => run(['package test\nf(x) := x + 1\np := f("a")'], 'data.test.p'),
    typeErr('data.test.f: invalid argument(s)'),
  );
  assert.equal(run(['package test\nf(x) := x + 1\np := f(1)'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":2}]}]');
  // A body that widens the parameter to `any` leaves the call unchecked (it compiles; the call
  // itself is undefined at evaluation because neither body holds for `"a"`).
  assert.equal(
    run(['package test\nf(x) := x + 1 if { x > 0 }\nf(x) := x + 2 if { x <= 0 }\np := f("a")'], 'data.test.p'),
    '[]',
  );
  // Two definitions with different parameter types give a union parameter.
  assert.throws(
    () => run(['package test\nf(x) := 1 if { x == 1 }\nf(x) := "a" if { x == "a" }\np := f(true)'], 'data.test.p'),
    typeErr('data.test.f: invalid argument(s)'),
  );
  assert.equal(
    run(['package test\nf(x) := 1 if { x == 1 }\nf(x) := "a" if { x == "a" }\np := f("a")'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":"a"}]}]',
  );
  // A reference into a parameter fixes it to `any`, so the call is unchecked (it compiles; the
  // call itself is undefined at evaluation because `1.a` has no value).
  assert.equal(
    run(['package test\nf(x) := x.a + 1\np := f(1)'], 'data.test.p'),
    '[]',
  );
});

test('match errors only for `=`/`==` as a body literal', () => {
  assert.throws(
    () => run(['package test\np if { 1 == "a" }'], 'data.test.p'),
    typeErr('match error'),
  );
  assert.throws(
    () => run(['package test\np if { equal(1, "a") }'], 'data.test.p'),
    typeErr('match error'),
  );
  // As a rule value, the same comparison is just false — no unification, no error.
  assert.equal(run(['package test\np := 1 == "a"'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":false}]}]');
  // `!=` never unifies.
  assert.equal(run(['package test\np if { 1 != "a" }'], 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
});

test('undefined references into objects, arrays, sets, and packages', () => {
  assert.throws(
    () => run(['package test\np := {"a": 1}.b'], 'data.test.p'),
    typeErr('undefined ref: {"a": 1}.b'),
  );
  assert.throws(
    () => run(['package test\np := y if { x := {"a": 1}; y := x.b }'], 'data.test.p'),
    typeErr('undefined ref: x.b'),
  );
  assert.throws(
    () => run(['package test\np := y if { x := [1, 2]; y := x[5] }'], 'data.test.p'),
    typeErr('undefined ref: x[5]'),
  );
  assert.throws(
    () => run(['package test\np := y if { x := set(); y := x[1] }'], 'data.test.p'),
    typeErr('undefined ref: x[1]'),
  );
  // A variable segment into a set is fine (checked by type only); the reference is undefined at
  // evaluation because the set is empty.
  assert.equal(
    run(['package test\np := y if { x := set(); i := 1; y := x[i] }'], 'data.test.p'),
    '[]',
  );
  // A missing key under a package is fine (a package is open); past a known rule it is not.
  assert.equal(run(['package test\np := 1'], 'data.test.missing'), '[]');
  assert.throws(
    () => run(['package test\np := 1\nq := p.foo'], 'data.test.q'),
    typeErr('undefined ref: data.test.p.foo'),
  );
  // An object literal with a dynamic key admits no ground reference.
  assert.throws(
    () => run(['package test\np := y if { k := "a"; x := {[k]: 1}; y := x.a }'], 'data.test.p'),
    typeErr('undefined ref: x.a'),
  );
  // A scalar (non-string) key is a static field.
  assert.equal(
    run(['package test\np := y if { x := {1: "a"}; y := x[1] }'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":"a"}]}]',
  );
});

test('a function used as a reference, not called', () => {
  assert.throws(
    () => run(['package test\nf(x) := x\np := data.test.f'], 'data.test.p'),
    typeErr('function data.test.f used as reference, not called'),
  );
  assert.throws(
    () => run(['package test\nf(x) := x\np := [data.test.f]'], 'data.test.p'),
    typeErr('function data.test.f used as reference, not called'),
  );
  // A reference past a function names the whole reference.
  assert.throws(
    () => run(['package test\nf(x) := x\np := data.test.f.a'], 'data.test.p'),
    typeErr('function data.test.f.a used as reference, not called'),
  );
});

test('arity is the modules stage error, and it beats a later undefined function', () => {
  assert.throws(
    () => run(['package test\np := count(1, 2)\nq := data.test.nope(1)'], 'data.test.p'),
    typeErr('count: arity mismatch'),
  );
  assert.throws(
    () => run(['package test\nf(x) := x\np := f(1, 2)'], 'data.test.p'),
    typeErr('function data.test.f has arity 1, got 2 arguments'),
  );
});

test('ordering: modules before the query, traversal order within a scope', () => {
  // A module type error beats a query undefined function.
  assert.throws(
    () => run(['package test\np := count(1)'], 'data.test.nope(1)'),
    typeErr('count: invalid argument(s)'),
  );
  // A query undefined function beats a query type error.
  assert.throws(
    () => run(['package test\np := 1'], 'data.test.nope(1); count(2)'),
    typeErr('undefined function data.test.nope'),
  );
  // An undefined reference in an earlier literal beats a type error in a later one.
  assert.throws(
    () => run(['package test\np := y if { x := {"a": 1}; y := x.b; z := count(1) }'], 'data.test.p'),
    typeErr('undefined ref: x.b'),
  );
  // A type error in an earlier rule beats an undefined reference in a later one.
  assert.throws(
    () => run(['package test\np := count(1)\nq := {"a": 1}.b'], 'data.test.p'),
    typeErr('count: invalid argument(s)'),
  );
  // A module undefined reference beats a query type error.
  assert.throws(
    () => run(['package test\np := {"a": 1}.b'], 'count(1)'),
    typeErr('undefined ref: {"a": 1}.b'),
  );
  // Within one call, the call's own error comes before an undefined reference in its argument.
  assert.throws(
    () => run(['package test\np := y if { x := {"a": 1}; y := x.b + "s" }'], 'data.test.p'),
    typeErr('plus: invalid argument(s)'),
  );
});

test('object argument compatibility: fields, unions, and dynamic parts', () => {
  // A static object must have the same fields as the parameter.
  assert.throws(
    () => run(['package test\nf(x) := 1 if { x = {"a": 1}}\np := f({"a": 1, "b": 2})'], 'data.test.p'),
    typeErr('data.test.f: invalid argument(s)'),
  );
  // A parameter with a dynamic part excuses missing static fields.
  assert.equal(
    run(['package test\nf(x) := 1 if { x = json.marshal_with_options({}, {"indent": "x"})}\np := 1'], 'data.test.p'),
    '[{"expressions":[{"text":"data.test.p","value":1}]}]',
  );
  // A dynamic-key object fits a static parameter by overlap (it compiles; at evaluation the
  // dynamic-key object does not unify with the static pattern, so the rule is undefined).
  assert.equal(
    run(['package test\nf(x) := 1 if { x = {"a": 1}}\np := y if { k := "a"; y := f({[k]: 1}) }'], 'data.test.p'),
    '[]',
  );
});
