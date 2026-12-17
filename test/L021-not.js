// L021-not: Negation `not expr`, undefined as true (DESIGN.md "Leaves").
// Every expectation below was cross-checked directly against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalValue = (modules, query, opts = {}) => {
  const rows = JSON.parse(rego({ modules, query, ...opts }));
  return rows.map((r) => r.expressions[0].value);
};

function expectErr(modules, query, code, message, opts = {}) {
  assert.throws(
    () => rego({ modules, query, ...opts }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      assert.equal(err.message, message);
      return true;
    },
  );
}

test('undefined as true: a defined expression fails the negation, an undefined one holds', () => {
  assert.deepEqual(evalValue(['package t\np := 1\nq if { not p }'], 'data.t'), [{ p: 1 }]);
  assert.deepEqual(evalValue(['package t\nq if { not input.a.b.c }'], 'data.t.q'), [true]);
  assert.deepEqual(evalValue(['package t\na if { not true }\nb if { not false }\nc if { not 1 == 2 }\nd if { not 1 != 2 }'], 'data.t'), [{ b: true, c: true }]);
});

test('negation of membership and of iteration over it', () => {
  assert.deepEqual(evalValue(['package t\nq if { not 5 in [1,2] }\nr if { not 1 in [1,2] }'], 'data.t'), [{ q: true }]);
  assert.deepEqual(evalValue(['package t\narr := [1, 2, 3]\nq contains i if { arr[i]; not arr[i] > 2 }'], 'data.t.q'), [[0, 1]]);
});

test('undefined function values and output arguments negate as undefined', () => {
  assert.deepEqual(evalValue(['package t\nf(x) := y if { y := x * 2 }\ng if { not f(2, 5) }\nh if { not f(2, 4) }'], 'data.t'), [{ g: true }]);
});

test('comprehensions inside and around a negation', () => {
  assert.deepEqual(evalValue(['package t\nq if { not [x | x := 1] }\nr if { not [x | x := 0] }'], 'data.t'), [{}]);
  assert.deepEqual(evalValue(['package t\narr := [1,2,3]\nq := [x | x := arr[_]; not x > 1]'], 'data.t.q'), [[1]]);
});

test('lifted and in-place refs: `==` in a query lifts, `=` keeps the ref inside', () => {
  assert.deepEqual(evalValue(['package t\nq if { not input.a = 1 }\nr if { not input.zz == 1 }'], 'data.t'), [{ q: true, r: true }]);
});

test('a negated literal reads no variable it does not bind: unsafe vars still error', () => {
  expectErr(['package t\nq if { not zz }'], 'data.t.q', 'rego_unsafe_var_error', 'var zz is unsafe');
  expectErr(['package t\nusers := [{"n":1}]\nq if { not data.t.users[i].n == 5 }'], 'data.t.q', 'rego_unsafe_var_error', 'var i is unsafe');
});

test('assignment inside a negation is OPA compile error', () => {
  expectErr(['package t\np := 1\nq if { not p := 2 }'], 'data.t.q', 'rego_compile_error', 'cannot assign vars inside negated expression');
});

test('keyword literals may not follow `not`', () => {
  expectErr(['package t\np := 1\nq if { not not p }'], 'data.t.q', 'rego_parse_error', 'unexpected not keyword');
  expectErr(['package t\nimport rego.v1\nq if { not some x in [1] }'], 'data.t.q', 'rego_parse_error', "unexpected some keyword: illegal negation of 'some'");
  expectErr(['package t\nimport rego.v1\nq if { not every x in [1] { x > 0 } }'], 'data.t.q', 'rego_parse_error', "unexpected every keyword: illegal negation of 'every'");
});

test('a `with` on a negated literal replaces the documents around the whole literal', () => {
  assert.deepEqual(evalValue(['package t\np := input.x\nq if { not p with input as {"x": 1} }\nr if { not p with input as {} }'], 'data.t'), [{ r: true }]);
});

test('queries negate directly', () => {
  assert.deepEqual(evalValue(['package t\np := 1'], 'not data.t.p'), []);
  assert.deepEqual(evalValue(['package t\np := 1'], 'not data.t.zz'), [true]);
});

test('grouping and explicit bodies under rego.v2, and plain parens elsewhere', () => {
  const mods = ['package t\nimport rego.v2\np := 1\nq if { not (p and true) }\nr if { not (p and false) }'];
  assert.deepEqual(evalValue(mods, 'data.t'), [{ p: 1, r: true }]);
  expectErr(['package t\nimport rego.v2\np := 1\nq if { not not (p) }'], 'data.t.q', 'rego_parse_error', 'unexpected not keyword');
  assert.deepEqual(evalValue(['package t\nq if { not (1 == 2) }'], 'data.t.q'), [true]);
});

test('`and`/`or` wrap the negated literal, they do not join it', () => {
  const mods = ['package t\nimport rego.v2\np := 1\nq if { not p and false }\nr if { not true and p }'];
  assert.deepEqual(evalValue(mods, 'data.t'), [{ p: 1 }]);
});
