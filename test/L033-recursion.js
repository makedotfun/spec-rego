// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// Every expectation below was cross-checked directly against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

function expectRecursion(modules, query, message) {
  assert.throws(
    () => rego({ modules, query }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, 'rego_recursion_error');
      assert.equal(err.message, message);
      return true;
    },
  );
}

const value = (modules, query) => JSON.parse(rego({ modules, query }))[0].expressions[0].value;

test('direct and indirect rule cycles, queried or not', () => {
  assert.equal(typeof checkRecursion, 'function');
  expectRecursion(['package t\np := p'], 'data.t.p', 'rule data.t.p is recursive: data.t.p -> data.t.p');
  expectRecursion(
    ['package t\np := q\nq := r\nr := p\ns := 1'],
    'data.t.s',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.r -> data.t.p',
  );
  expectRecursion(
    ['package t\na := b\nb := c\nc := d\nd := a'],
    'data.t.a',
    'rule data.t.a is recursive: data.t.a -> data.t.b -> data.t.c -> data.t.d -> data.t.a',
  );
  // The first rule in the cycle, in rule order, is the one named.
  expectRecursion(
    ['package t\nz := y\na := b\nb := c\nc := a\ny := x\nx := z'],
    'data.t.a',
    'rule data.t.z is recursive: data.t.z -> data.t.y -> data.t.x -> data.t.z',
  );
});

test('function cycles, however the call is written', () => {
  expectRecursion(
    ['package t\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'],
    'data.t.q',
    'rule data.t.f is recursive: data.t.f -> data.t.g -> data.t.h -> data.t.f',
  );
  expectRecursion(
    ['package t\nf(x) := data.t.g(x)\ng(x) := data.t.h(x)\nh(x) := data.t.f(x)'],
    'data.t.f(1)',
    'rule data.t.f is recursive: data.t.f -> data.t.g -> data.t.h -> data.t.f',
  );
  expectRecursion(
    ['package t\np := f(1)\nf(x) := q\nq := p'],
    'data.t.p',
    'rule data.t.p is recursive: data.t.p -> data.t.f -> data.t.q -> data.t.p',
  );
});

test('may-be recursion through a variable segment', () => {
  expectRecursion(
    ['package t\np := data.t[x]'],
    'data.t.p',
    'rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")',
  );
});

test('rules are named by their ref, variable segments included', () => {
  expectRecursion(
    ['package t\np[x] := 1 if { x := q }\nq := r\nr := p'],
    'data.t.p',
    'rule data.t.p[x] is recursive: data.t.p[x] -> data.t.q -> data.t.r -> data.t.p[x]',
  );
  expectRecursion(
    ['package t\np[q] := 1\nq := r\nr := p'],
    'data.t.p',
    'rule data.t.p[__local0__] is recursive: data.t.p[__local0__] -> data.t.q -> data.t.r -> data.t.p[__local0__]',
  );
});

test('recursion stands before type errors and after safety', () => {
  expectRecursion(
    ['package t\np := q\nq := r\nr := p\ns := 1 + "a"'],
    'data.t.p',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.r -> data.t.p',
  );
  assert.throws(
    () => rego({ modules: ['package t\np := q\nq := r\nr := p\ns := zzz'], query: 'data.t.p' }),
    (err) => err.code === 'rego_unsafe_var_error' && err.message === 'var zzz is unsafe',
  );
});

test('acyclic rules and functions still evaluate', () => {
  assert.equal(value(['package t\np := q + r\nq := r + 1\nr := 1'], 'data.t.p'), 3);
  assert.equal(value(['package t\nf(x) := g(x) + g(x)\ng(x) := x + 1'], 'data.t.f(1)'), 4);
  assert.equal(rego({ modules: ['package t\np := data.t.q.a\nq.b := 1'], query: 'data.t.p' }), '[]');
});
