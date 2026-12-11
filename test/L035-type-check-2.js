// L035-type-check: the type checker over the catalogue's declarations and the rules' inferred types,
// and the functions stage's undefined-function check. Cases are driven by OPA v1.23.0 (`opa check` /
// `opa eval --format json`): each case is the first error OPA reports (code + message), or the result
// text for a valid program. `data` is a JSON string, as `rego()` requires.

import assert from 'node:assert/strict';
import test from 'node:test';
import { err, isErr, compileErr, rego, TYPE } from './L035-type-check-harness.js';

// --- Equality and membership --------------------------------------------------

test('eq of a number and a string', () => {
  isErr(['package test\np := 1\n\nq := "a"\n\nr if { p == q }'], 'data.test.r', TYPE, 'match error');
});

test('eq of literals', () => {
  isErr(['package test\np if { 1 == "a" }'], 'data.test.p', TYPE, 'match error');
});

test('eq under not is still checked', () => {
  isErr(['package test\np if { not 1 == "a" }'], 'data.test.p', TYPE, 'match error');
});

test('neq is not eq: no match check', () => {
  assert.equal(err(['package test\np if { 1 != "a" }'], 'data.test.p'), null);
});

test('in, element against the wrong element type', () => {
  isErr(['package test\np if { "a" in [1, 2] }'], 'data.test.p', TYPE, 'match error');
});

test('in, element against a var of the wrong element type', () => {
  isErr(['package test\np if { x := [1, 2]; "a" in x }'], 'data.test.p', TYPE, 'match error');
});

test('in, matching element type', () => {
  assert.equal(err(['package test\np if { 1 in [1, 2] }'], 'data.test.p'), null);
});

// --- Undefined refs ------------------------------------------------------------

test('undefined ref, object literal, missing key', () => {
  isErr(['package test\np if { x := {"a": 1}; x["b"] }'], 'data.test.p', TYPE, 'undefined ref: x.b');
});

test('undefined ref, object literal, dot key', () => {
  isErr(['package test\np if { x := {"a": 1}; x.b }'], 'data.test.p', TYPE, 'undefined ref: x.b');
});

test('undefined ref, array out of bounds', () => {
  isErr(['package test\np if { x := [1, 2]; x[5] }'], 'data.test.p', TYPE, 'undefined ref: x[5]');
});

test('undefined ref, negative array index', () => {
  isErr(['package test\np if { x := [1, 2]; x[-1] }'], 'data.test.p', TYPE, 'undefined ref: x[-1]');
});

test('undefined ref, string index into an array', () => {
  isErr(['package test\np if { x := [1, 2]; i := "a"; x[i] }'], 'data.test.p', TYPE, 'undefined ref: x[i]');
});

test('undefined ref, rule value', () => {
  isErr(['package test\np := {"a": 1}\n\nq if { p["b"] }'], 'data.test.q', TYPE, 'undefined ref: data.test.p.b');
});

test('undefined ref, chained', () => {
  isErr(['package test\np if { x := {"a": 1}; x.a.b }'], 'data.test.p', TYPE, 'undefined ref: x.a.b');
});

test('undefined ref defers to a failing call', () => {
  isErr(
    ['package test\np if { x := {"a": 1}; x["b"] + "s" }'],
    'data.test.p',
    TYPE,
    'plus: invalid argument(s)',
  );
});

test('undefined ref flushes when the call passes', () => {
  isErr(
    ['package test\np if { x := {"a": 1}; x["b"] + 1 }'],
    'data.test.p',
    TYPE,
    'undefined ref: x.b',
  );
});

test('undefined ref, bare ref reports directly', () => {
  isErr(['package test\np if { x := {"a": 1}; count(x["b"]) }'], 'data.test.p', TYPE, 'undefined ref: x.b');
});

// --- Unification, overlap -------------------------------------------------------

test('static tuple, var index is the union', () => {
  assert.equal(err(['package test\np if { x := [1, "a"]; i := 0; count(x[i]) }'], 'data.test.p'), null);
});

test('static tuple, ground index is exact', () => {
  isErr(['package test\np if { x := [1, "a"]; count(x[0]) }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('object subset is a valid argument', () => {
  assert.equal(
    compileErr(['package test\np if { json.marshal_with_options(1, {"indent": "  "}) }'], 'data.test.p'),
    null,
  );
});

test('object field of the wrong type is not', () => {
  assert.deepEqual(
    compileErr(['package test\np if { json.marshal_with_options(1, {"indent": 1}) }'], 'data.test.p'),
    { code: TYPE, message: 'json.marshal_with_options: invalid argument(s)' },
  );
});

test('function used as a value', () => {
  isErr(
    ['package test\nf(x) := x + 1\n\np := f'],
    'data.test.p',
    TYPE,
    'function data.test.f used as reference, not called',
  );
});

test('mixed-type rule definitions are a union', () => {
  assert.equal(
    err(['package test\np := 1 if { input == 1 }\n\np := "a" if { input == 2 }'], 'data.test.p', '{}', '1'),
    null,
  );
});

test('query is checked', () => {
  isErr(['package test\np := 1'], 'count(1) = x', TYPE, 'count: invalid argument(s)');
});

test('not descends', () => {
  isErr(['package test\np if { not count(1) }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('every body is not checked', () => {
  assert.equal(err(['package test\np if { every x in [1, 2] { count(x) } }'], 'data.test.p'), null);
});

test('every domain is checked', () => {
  isErr(['package test\np if { every x in count(1) { x == 1 } }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('with does not suppress the check', () => {
  isErr(['package test\np if { count(1) with input as 2 }'], 'data.test.p', TYPE, 'count: invalid argument(s)');
});

test('head uses body-bound vars', () => {
  isErr(['package test\np := x + 1 if { x := "a" }'], 'data.test.p', TYPE, 'plus: invalid argument(s)');
});

test('head error comes before a body error', () => {
  isErr(
    ['package test\np := count(1) if { plus(1, "a") }'],
    'data.test.p',
    TYPE,
    'count: invalid argument(s)',
  );
});

test('only the first error is reported', () => {
  isErr(
    ['package test\np if { count(1); plus(1, "a") }'],
    'data.test.p',
    TYPE,
    'count: invalid argument(s)',
  );
});

test('valid program returns its result', () => {
  assert.equal(
    rego({ modules: ['package test\np := 1 + 2'], data: '{}', input: undefined, query: 'data.test.p = x' }),
    '[{"bindings":{"x":3},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
});
