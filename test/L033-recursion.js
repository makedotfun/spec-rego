// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// Every expectation below was cross-checked directly against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

const value = (modules, query = 'data') => JSON.parse(rego({ modules, query }));

function expectRecursion(modules, message, count = 1) {
  assert.throws(
    () => rego({ modules, query: 'data' }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, 'rego_recursion_error');
      assert.equal(err.message, message);
      assert.equal(err.errors.length, count);
      return true;
    },
  );
}

test('self, mutual and longer cycles, one error per rule on the cycle', () => {
  assert.equal(typeof checkRecursion, 'function');
  expectRecursion(['package test\np := data.test.p'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := data.test.q\nq := data.test.p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p', 2);
  expectRecursion(['package test\np := data.test.q\nq := data.test.r\nr := data.test.p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p', 3);
  // A rule that only leads into a cycle is not itself reported.
  expectRecursion(['package test\np := data.test.q\nq := data.test.r\nr := data.test.q'],
    'rule data.test.q is recursive: data.test.q -> data.test.r -> data.test.q', 2);
  // An unused recursive rule still fails the compile.
  expectRecursion(['package test\np := 1\nq := data.test.q'],
    'rule data.test.q is recursive: data.test.q -> data.test.q');
});

test('functions, partial rules, else chains and comprehensions', () => {
  expectRecursion(['package test\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f', 3);
  expectRecursion(['package test\nf(x) := data.test.p\np := f(1)'],
    'rule data.test.f is recursive: data.test.f -> data.test.p -> data.test.f', 2);
  expectRecursion(['package test\np contains 1 if { data.test.p }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np[k] := 1 if { k := "a"; data.test.p }'],
    'rule data.test.p[k] is recursive: data.test.p[k] -> data.test.p[k]');
  expectRecursion(['package test\np := 1 if { input.x } else := data.test.p if { true }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := [x | x := data.test.p]'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := 1 if { not data.test.p }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('general refs, ref heads and whole-document refs', () => {
  expectRecursion(['package test\np.q := data.test.s\ns := data.test.p'],
    'rule data.test.p.q is recursive: data.test.p.q -> data.test.s -> data.test.p.q', 2);
  expectRecursion(['package test\np[x].foo := data.test.p[y].foo if { x := "a"; y := "b" }'],
    'rule data.test.p[x].foo is recursive: data.test.p[x].foo -> data.test.p[x].foo');
  expectRecursion(['package test\np[data.test.p] := 1'],
    'rule data.test.p[__local0__] is recursive: data.test.p[__local0__] -> data.test.p[__local0__]');
  expectRecursion(['package test\np := data'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np["a b"] := data.test.p["a b"]'],
    'rule data.test.p["a b"] is recursive: data.test.p["a b"] -> data.test.p["a b"]');
});

test('dynamic segments may be recursive, explained as OPA explains them', () => {
  expectRecursion(['package test\np := data[input.path].p'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p '
    + '(data[input.path].p refers to data.test.p if input.path is "test")');
  expectRecursion(['package test\np := data[x][y]'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p '
    + '(data[x][y] refers to data.test.p if x is "test" and y is "p")');
  expectRecursion(['package test\np := data[x].q\nq := data.test.p'],
    'rule data.test.p may be recursive: data.test.p -> data.test.q -> data.test.p '
    + '(data[x].q refers to data.test.q if x is "test")', 2);
  expectRecursion(['package policy\ndeny contains message if {\n'
    + ' some name in ["policy", "other"]\n some message in data[name].deny\n}'],
  'rule data.policy.deny may be recursive: data.policy.deny -> data.policy.deny '
    + '(data[name].deny refers to data.policy.deny if name is "policy" '
    + '(name is one of ["policy", "other"]))');
  expectRecursion(['package test\nf(x) := data[x].f'],
    'rule data.test.f may be recursive: data.test.f -> data.test.f '
    + '(data[x].f refers to data.test.f if x is "test" (x is an argument of data.test.f))');
  // An unbound variable in a body iterates every document: a must edge.
  expectRecursion(['package test\np := 1 if { data[y].p }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('narrowed dynamic segments are not recursive', () => {
  assert.ok(value(['package test\np := 1 if { x := "other"; data[x].p }']));
  assert.ok(value(['package test\np := 1 if { x = "other"; data[x].p }']));
  assert.ok(value(['package test\np := 1 if { some x in ["other"]; data[x].p }']));
  assert.ok(value(['package test\np := 1 if { x := "other"; y := x; data[y].p }']));
  expectRecursion(['package test\np := 1 if { x := "test"; data[x].p }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('acyclic programs compile and evaluate', () => {
  const rows = value(['package test\np := data.test.q + data.test.r\nq := data.test.s\n'
    + 'r := data.test.s\ns := 1'], 'data.test.p');
  assert.equal(rows[0].expressions[0].value, 2);
  assert.ok(value(['package test\np.q.r := 1\ns := data.test.p']));
  // Query-only reference to a rule is no recursion.
  assert.ok(value(['package test\np := 1'], 'data.test.p'));
});
