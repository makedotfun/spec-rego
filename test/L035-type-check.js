// L035-type-check: the type checker over the catalogue's declarations and the rules' inferred types,
// and the functions stage's undefined-function check. Cases are driven by OPA v1.23.0 (`opa check` /
// `opa eval --format json`): each case is the first error OPA reports (code + message), or the result
// text for a valid program. `data` is a JSON string, as `rego()` requires.

import assert from 'node:assert/strict';
import test from 'node:test';
import { err, isErr, TYPE, COMPILE } from './L035-type-check-harness.js';

// --- Undefined functions (functions stage) ---------------------------------

test('undefined function, bare call', () => {
  isErr(['package test\np if { f(1) }'], 'data.test.p', TYPE, 'undefined function f');
});

test('undefined function, dotted call', () => {
  isErr(['package test\np if { data.test.f(1) }'], 'data.test.p', TYPE, 'undefined function data.test.f');
});

test('undefined function, input call', () => {
  isErr(['package test\np if { input.f(1) }'], 'data.test.p', TYPE, 'undefined function input.f');
});

test('undefined function, var segment call', () => {
  isErr(['package test\np if { data.test[x](1) }'], 'data.test.p', TYPE, 'undefined function data.test[x]');
});

test('undefined function, shadowed in rule head ref', () => {
  isErr(['package test\np[f(1)] := 1 if { f := 2 }'], 'data.test.p', COMPILE, 'called function f shadowed');
});

test('undefined function, shadowed in rule head value', () => {
  isErr(['package test\np := f(1) if { f := 2 }'], 'data.test.p', TYPE, 'undefined function f');
});

test('undefined function, shadowed in object rule value', () => {
  isErr(['package test\np["a"] := f(1) if { f := 2 }'], 'data.test.p', TYPE, 'undefined function f');
});

test('undefined function, shadowed in set rule', () => {
  isErr(['package test\np contains f(1) if { f := 2 }'], 'data.test.p', TYPE, 'undefined function f');
});

test('defined function, shadowed in rule head ref', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np[f(1)] := 1 if { f := 2 }'],
    'data.test.p',
    COMPILE,
    'called function f shadowed',
  );
});

test('undefined function in head, no local', () => {
  isErr(['package test\np[f(1)] := 1 if { true }'], 'data.test.p', TYPE, 'undefined function f');
});

// --- Builtin argument types -------------------------------------------------

test('count of a number', () => {
  isErr(['package test\np if { count(1) }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('plus of a string', () => {
  isErr(['package test\np if { x := "a"; y := x + 1 }'], 'data.test.p', TYPE, 'plus: invalid argument(s)');
});

test('count of a var bound to a number', () => {
  isErr(['package test\np if { x := 1; count(x) }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('count of an array element', () => {
  isErr(['package test\np if { x := [1, 2]; count(x[0]) }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('object.get of a number', () => {
  isErr(['package test\np if { object.get(1, "a", 2) }'], 'data.test.p', TYPE, 'object.get: invalid argument(s)');
});

test('count arity, too many', () => {
  isErr(['package test\np if { count([1], x, y) }'], 'data.test.p', TYPE, 'count: arity mismatch');
});

test('count arity, too few', () => {
  isErr(['package test\np if { count() }'], 'data.test.p', TYPE, 'count: arity mismatch');
});

test('count output arg of the wrong type', () => {
  isErr(['package test\np if { count([1], "b") }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('count output arg of the right type', () => {
  assert.equal(err(['package test\np if { count([1], 1) }'], 'data.test.p'), null);
});

test('plus output arg of the wrong type', () => {
  isErr(['package test\np if { plus(1, 2, "a") }'], 'data.test.p', TYPE, 'plus: invalid argument(s)');
});

test('nested output arg is an arity error', () => {
  isErr(['package test\np if { x := count([1], n) }'], 'data.test.p', TYPE, 'count: arity mismatch');
});

test('arity is checked before argument types', () => {
  isErr(['package test\np if { count(1, 2, 3) }'], 'data.test.p', TYPE, 'count: arity mismatch');
});

// --- User functions ----------------------------------------------------------

test('user function, wrong argument type', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np if { f("a") }'],
    'data.test.p',
    TYPE,
    'data.test.f: invalid argument(s)',
  );
});

test('user function, wrong result type', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np if { count(f(1)) }'],
    'data.test.p',
    TYPE,
    'count: invalid argument(s)',
  );
});

test('user function, pattern argument type', () => {
  isErr(
    ['package test\nf([x]) := x + 1\n\np if { f("a") }'],
    'data.test.p',
    TYPE,
    'data.test.f: invalid argument(s)',
  );
});

test('user function, pattern argument type, array of strings', () => {
  isErr(
    ['package test\nf([x]) := x + 1\n\np if { f(["a"]) }'],
    'data.test.p',
    TYPE,
    'data.test.f: invalid argument(s)',
  );
});

test('user function, arity', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np if { f(1, 2, 3) }'],
    'data.test.p',
    TYPE,
    'function data.test.f has arity 1, got 3 arguments',
  );
});

test('user function, one extra arg is the output', () => {
  assert.equal(err(['package test\nf(x) := x + 1\n\np if { f(1, 2) }'], 'data.test.p'), null);
});

test('user function, wrong output type', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np if { f(1, "a") }'],
    'data.test.p',
    TYPE,
    'data.test.f: invalid argument(s)',
  );
});

test('multi-definition function, argument outside the union', () => {
  isErr(
    ['package test\nf(x) := x + 1 if { x == 1 }\n\nf(x) := x if { x == "a" }\n\np if { f(true) }'],
    'data.test.p',
    TYPE,
    'data.test.f: invalid argument(s)',
  );
});

test('multi-definition function, result union overlaps', () => {
  assert.equal(
    err(['package test\nf(x) := x + 1 if { x == 1 }\n\nf(x) := x if { x == "a" }\n\np if { count(f(1)) }'], 'data.test.p'),
    null,
  );
});
