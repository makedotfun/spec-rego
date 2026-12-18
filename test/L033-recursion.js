// L033-recursion: rules and functions that depend on themselves, rego_recursion_error (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: a complete rule or a function on a dependency cycle is a compile
// error, called or not; a cycle of partial rules alone compiles. Every error case is paired with the query
// `1 = x`, which calls no rule, so the error is the compile stage's, never evaluation's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const uncalled = (modules, extra = {}) => rego({ modules, query: '1 = x', ...extra });
const recursionError = (modules, extra = {}) => {
  try {
    uncalled(modules, extra);
  } catch (err) {
    return err;
  }
  return null;
};
const expectRecursion = (modules, message, extra = {}) => {
  const err = recursionError(modules, extra);
  assert.equal(err?.name, 'RegoError');
  assert.equal(err?.code, 'rego_recursion_error');
  assert.equal(err?.message, message);
};
const p = (modules, query = 'data.test.p = x', extra = {}) => JSON.parse(rego({ modules, query, ...extra }))
  .map((row) => row.bindings?.x);

test('complete rules that depend on themselves', () => {
  expectRecursion(['package test\np := p + 1\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := q\nq := p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p');
  expectRecursion(['package test\np := q\nq := r\nr := p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p');
  expectRecursion(['package test\na := b\nb := c\nc := d\nd := a\n'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d -> data.test.a');
  expectRecursion(['package test\np := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := [x | x := p]\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np if { not p }\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := 1 if { false } else := p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := {p: 1}\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('recursion through virtual documents and across packages', () => {
  expectRecursion(['package test\np := data.test\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
  expectRecursion(['package test\np := data.test.q\nq := data.test\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p');
  expectRecursion(['package test\np := data.lib.q\n', 'package lib\nq := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.lib.q -> data.test.p');
  expectRecursion(['package test\np.q := p\n'],
    'rule data.test.p.q is recursive: data.test.p.q -> data.test.p.q');
});

test('functions that depend on themselves, and rules through functions', () => {
  expectRecursion(['package test\nf(x) := f(x)\n'],
    'rule data.test.f is recursive: data.test.f -> data.test.f');
  expectRecursion(['package test\nf(x) := g(x)\ng(x) := f(x)\n'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.f');
  expectRecursion(['package test\nf(x) := 1 if { x <= 1 }\nf(x) := x * f(x - 1) if { x > 1 }\n'],
    'rule data.test.f is recursive: data.test.f -> data.test.f');
  expectRecursion(['package test\np := f(1)\nf(x) := p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.f -> data.test.p');
  expectRecursion(['package test\nf(x) := p[x]\np := {"a": f("a")}\n'],
    'rule data.test.f is recursive: data.test.f -> data.test.p -> data.test.f');
});

test('a ref that may name the rule: may be recursive, with OPA\'s explanation', () => {
  expectRecursion(['package test\np := data.test[x] if { x := input.k }\n'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p (data.test[x] refers to data.test.p if x is "p")');
});

test('partial rules alone may be recursive; a complete rule on the cycle may not', () => {
  assert.deepEqual(p(['package test\np contains x if { x := p[_] }\n'], '1 = x'), [1]);
  assert.deepEqual(p(['package test\np[k] := v if { v := p[k] }\n'], '1 = x'), [1]);
  assert.deepEqual(p(['package test\na contains x if { x := b[_] }\nb contains x if { x := a[_] }\n'], '1 = x'), [1]);
  expectRecursion(['package test\np contains x if { x := q }\nq := count(p)\n'],
    'rule data.test.q is recursive: data.test.q -> data.test.p -> data.test.q');
  expectRecursion(['package test\np := count(q)\nq contains x if { x := p }\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p');
});

test('near twins that compile: acyclic rules and functions evaluate', () => {
  assert.deepEqual(p(['package test\np := q + 1\nq := r + 1\nr := 1\n']), [3]);
  assert.deepEqual(p(['package test\np := q + r\nq := 1\nr := 2\n']), [3]);
  assert.deepEqual(p(['package test\nf(x) := g(x) + 1\ng(x) := x * 2\np := f(3)\n']), [7]);
  assert.deepEqual(p(['package test\np := data.test.q\nq := 5\n']), [5]);
  assert.deepEqual(p(['package test\np := q[x] if { x := "a" }\nq := {"a": 9}\n']), [9]);
  assert.deepEqual(p(['package test\np contains 1\np contains 2\nq := count(p)\n'], 'data.test.q = x'), [2]);
});

test('the recursion error is a compile error: it precedes query errors and type errors', () => {
  const err = recursionError(['package test\np := p\n'], {});
  assert.equal(err?.code, 'rego_recursion_error');
  let queryErr = null;
  try {
    rego({ modules: ['package test\np := p\n'], query: 'x = y' });
  } catch (e) {
    queryErr = e;
  }
  assert.equal(queryErr?.code, 'rego_recursion_error');
  expectRecursion(['package test\np := p\nq := count(5)\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p');
});
