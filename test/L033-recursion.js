// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// A cycle is refused at compile time however long it is and whether or not the query reaches
// it; a cycle through a dynamic ref segment is "may be recursive", with the ref and the
// segment values that would close it named.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'x := 1') => rego({ modules, query });

function recursive(modules, message, query) {
  assert.throws(
    () => run(modules, query),
    (err) => err.code === 'rego_recursion_error' && err.message === message,
  );
}

test('a rule that reads itself, directly or through others, however long the cycle', () => {
  recursive(['package test\np := p'], 'rule data.test.p is recursive: data.test.p -> data.test.p');
  recursive(
    ['package test\np := q\nq := p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
  );
  // Three and four long, and the query never reaches them: still compile errors.
  recursive(
    ['package test\np := q\nq := r\nr := p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
  recursive(
    ['package test\na := b\nb := c\nc := d\nd := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d -> data.test.a',
  );
  // The first cycle in source order is the first error, even when a shorter one follows it.
  recursive(
    ['package test\na := b\nb := c\nc := a\np := p'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.a',
  );
  // Every rule set on the cycle is reported.
  assert.throws(
    () => run(['package test\np := q\nq := r\nr := p']),
    (err) => err.errors.length === 3
      && err.errors[1].message === 'rule data.test.q is recursive: data.test.q -> data.test.r -> data.test.p -> data.test.q',
  );
});

test('functions that call themselves, directly or through other functions and rules', () => {
  recursive(['package test\nf(x) := f(x)'], 'rule data.test.f is recursive: data.test.f -> data.test.f');
  recursive(
    ['package test\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f',
  );
  recursive(
    ['package test\nf(x) := p\np := q\nq := f(1)'],
    'rule data.test.f is recursive: data.test.f -> data.test.p -> data.test.q -> data.test.f',
  );
});

test('a cycle across packages, through a ground multi-key head, and through else', () => {
  recursive(
    ['package a\np := data.b.q', 'package b\nq := data.c.r', 'package c\nr := data.a.p'],
    'rule data.a.p is recursive: data.a.p -> data.b.q -> data.c.r -> data.a.p',
  );
  recursive(
    ['package test\np.q := r\nr := s\ns := data.test.p'],
    'rule data.test.p.q is recursive: data.test.p.q -> data.test.r -> data.test.s -> data.test.p.q',
  );
  recursive(
    ['package test\np := 1 if { input.x } else := q if { true }\nq := r\nr := p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
  recursive(
    ['package test\ndefault p := 0\np := p if { input.x }'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
});

test('reading a whole document that holds the rule is recursion', () => {
  recursive(['package test\np := data'], 'rule data.test.p is recursive: data.test.p -> data.test.p');
  recursive(['package test\np := data.test'], 'rule data.test.p is recursive: data.test.p -> data.test.p');
  recursive(
    ['package test\np := q\nq := data.test'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
  );
});

test('a dynamic segment makes it may-be, and the error names what would close the cycle', () => {
  recursive(
    ['package test\np := data[input.k]'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p'
      + ' (data[input.k] refers to data.test.p if input.k is "test")',
  );
  // An unbound variable enumerates every child, so the cycle is certain, not may-be.
  recursive(
    ['package test\np := data[x].p'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
  recursive(
    ['package test\np := data[x][y].p'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
  recursive(
    ['package test\np := 1 if { x := input.k; data[x].p == 1 }'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p'
      + ' (data[x].p refers to data.test.p if x is "test" (x comes from input.k))',
  );
  recursive(
    ['package test\np contains m if { some name in ["test", "other"]; some m in data[name].p }'],
    'rule data.test.p may be recursive: data.test.p -> data.test.p'
      + ' (data[name].p refers to data.test.p if name is "test" (name is one of ["test", "other"]))',
  );
  // A may-be edge in a longer cycle: the whole cycle is may-be.
  recursive(
    ['package test\na := x if { x := input.k; data[x].b }\nb := c\nc := a'],
    'rule data.test.a may be recursive: data.test.a -> data.test.b -> data.test.c -> data.test.a'
      + ' (data[x].b refers to data.test.b if x is "test" (x comes from input.k))',
  );
});

test('acyclic dependencies are left alone', () => {
  const modules = ['package test\np := q\nq := r\nr := 1\nf(x) := p + x'];
  assert.equal(
    run(modules, 'x := data.test.f(1)'),
    '[{"bindings":{"x":2},"expressions":[{"text":"x := data.test.f(1)","value":true}]}]',
  );
  // A dynamic ref whose ground prefix cannot reach the rule, and one into another package.
  assert.equal(run(['package test\np := data.other[x]'], 'data.test.p'), '[]');
  assert.equal(
    run(['package a\np := data.b.q', 'package b\nq := 7'], 'x := data.a.p'),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := data.a.p","value":true}]}]',
  );
  // A local that shadows a rule name is not a read of the rule.
  assert.equal(
    run(['package test\np := 1 if { p := 2; p == 2 }'], 'x := data.test.p'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := data.test.p","value":true}]}]',
  );
  // A with target is replaced, not read.
  assert.equal(
    run(['package test\np := 1 if { true with data.test.p as 2 }'], 'x := data.test.p'),
    '[{"bindings":{"x":1},"expressions":[{"text":"x := data.test.p","value":true}]}]',
  );
});

test('a variable narrowed away from the rule is not recursion', () => {
  const ok = (modules, query, expected) => assert.equal(run(modules, query), expected);
  ok(
    ['package p\nr if { some root in ["foo", "bar"]; data[root].r }\nfoo := {"r": 1}'],
    'x := data.p.r',
    '[]',
  );
  ok(
    ['package p\nr if { root := "foo"; data[root].r }'],
    'x := 1',
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true}]}]',
  );
  ok(
    ['package p\nr if { roots := ["foo", "bar"]; some root in roots; data[root].r }'],
    'x := 1',
    '[{"bindings":{"x":1},"expressions":[{"text":"x := 1","value":true}]}]',
  );
  // Narrowed to the rule itself: certain, not may-be.
  recursive(
    ['package p\nr if { root := "p"; data[root].r }'],
    'rule data.p.r is recursive: data.p.r -> data.p.r',
  );
  // A builtin whose result type rules the value out: only "could refer to".
  recursive(
    ['package p\nr if { x := count([1]); data[x].r }'],
    'rule data.p.r may be recursive: data.p.r -> data.p.r (data[x].r could refer to data.p.r)',
  );
  // The same variable needing two values cannot be spelled out either.
  recursive(
    ['package p\nr if { x := input.a; data[x][x] }'],
    'rule data.p.r may be recursive: data.p.r -> data.p.r (data[x][x] could refer to data.p.r)',
  );
});
