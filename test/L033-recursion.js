// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, including its dynamic-recursion causes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

function errors(modules, query = 'data') {
  try {
    rego({ modules, query, input: '{"x":"p","y":"b","z":"a","a":"p","path":"policy"}' });
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    return err.errors.map((e) => `${e.code}: ${e.message}`);
  }
  return [];
}

const recursion = (message) => `rego_recursion_error: ${message}`;

test('direct, mutual and longer cycles, functions included', () => {
  assert.equal(typeof checkRecursion, 'function');
  assert.deepEqual(errors(['package policy\nrule_a := rule_a']), [
    recursion('rule data.policy.rule_a is recursive: data.policy.rule_a -> data.policy.rule_a'),
  ]);
  assert.deepEqual(errors(['package policy\nrule_a := rule_b\nrule_b := rule_a']), [
    recursion('rule data.policy.rule_a is recursive: data.policy.rule_a -> data.policy.rule_b -> data.policy.rule_a'),
    recursion('rule data.policy.rule_b is recursive: data.policy.rule_b -> data.policy.rule_a -> data.policy.rule_b'),
  ]);
  assert.deepEqual(errors(['package t\np := q\nq := r\nr := p']), [
    recursion('rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.r -> data.t.p'),
    recursion('rule data.t.q is recursive: data.t.q -> data.t.r -> data.t.p -> data.t.q'),
    recursion('rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r'),
  ]);
  assert.deepEqual(errors(['package t\nf(x) := g(x)\ng(x) := f(x)']), [
    recursion('rule data.t.f is recursive: data.t.f -> data.t.g -> data.t.f'),
    recursion('rule data.t.g is recursive: data.t.g -> data.t.f -> data.t.g'),
  ]);
  assert.deepEqual(errors(['package t\np := q\nq := 1'], 'data.t.p'), []);
});

test('extents, else chains and general ref heads', () => {
  assert.deepEqual(errors(['package policy\nrule := data']), [
    recursion('rule data.policy.rule is recursive: data.policy.rule -> data.policy.rule'),
  ]);
  assert.deepEqual(errors(['package rec9\nelse_self if { false } else if { else_self }']), [
    recursion('rule data.rec9.else_self is recursive: data.rec9.else_self -> data.rec9.else_self'),
  ]);
  assert.deepEqual(errors(['package test\np[x].foo.bar if { x := "a"; p[x].foo.bar }']), [
    recursion('rule data.test.p[x].foo.bar is recursive: data.test.p[x].foo.bar -> data.test.p[x].foo.bar'),
  ]);
  assert.deepEqual(errors([
    'package test\nresults[id] := 1 if { id := "bar" }\nresults.foo := 2 if { final_allow }\n'
    + 'final_allow if { results.foo == 3 }',
  ]), [
    recursion('rule data.test.results.foo is recursive: data.test.results.foo -> data.test.final_allow -> data.test.results.foo'),
    recursion('rule data.test.final_allow is recursive: data.test.final_allow -> data.test.results.foo -> data.test.final_allow'),
  ]);
});

test('a dynamic ref may be recursive, with its cause', () => {
  assert.deepEqual(errors(['package policy\nrule := data[input.path]']), [
    recursion('rule data.policy.rule may be recursive: data.policy.rule -> data.policy.rule '
      + '(data[input.path] refers to data.policy.rule if input.path is "policy")'),
  ]);
  assert.deepEqual(errors([
    'package policy\ndeny contains message if { some name in ["policy", "other"]; '
    + 'some message in data[name].deny }',
  ]), [
    recursion('rule data.policy.deny may be recursive: data.policy.deny -> data.policy.deny '
      + '(data[name].deny refers to data.policy.deny if name is "policy" (name is one of ["policy", "other"]))'),
  ]);
  assert.deepEqual(errors(['package p\nr if { x := input.x; data[x].r }']), [
    recursion('rule data.p.r may be recursive: data.p.r -> data.p.r '
      + '(data[x].r refers to data.p.r if x is "p" (x comes from input.x))'),
  ]);
  assert.deepEqual(errors(['package p\nf(x) := y if y := data[x].g\ng := f("q")']), [
    recursion('rule data.p.f may be recursive: data.p.f -> data.p.g -> data.p.f '
      + '(data[x].g refers to data.p.g if x is "p" (x is an argument of data.p.f))'),
    recursion('rule data.p.g may be recursive: data.p.g -> data.p.f -> data.p.g '
      + '(data[x].g in data.p.f refers to data.p.g if x is "p" (x is an argument of data.p.f))'),
  ]);
  assert.deepEqual(errors(['package a.b.c\nr if { x := input.x; y := input.y; z := input.z; data[x][y][z].r }']), [
    recursion('rule data.a.b.c.r may be recursive: data.a.b.c.r -> data.a.b.c.r '
      + '(data[x][y][z].r could refer to data.a.b.c.r)'),
  ]);
});

test('known values ahead of a ref narrow it', () => {
  assert.deepEqual(errors(['package p\nr if { some root in ["foo", "bar"]; data[root].r }'], 'data.p.r'), []);
  assert.deepEqual(errors(['package p\nr if { root := "foo"; data[root].r }'], 'data.p.r'), []);
  assert.deepEqual(errors(['package p\nroots := ["foo", "bar"]\nr if { data[["foo", "bar"][_]].r }'], 'data.p.r'), []);
  assert.deepEqual(errors(['package p\nr if { x := "p"; data[x].r }']), [
    recursion('rule data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errors(['package p\nr if { data[root].r; root = "foo" }']), [
    recursion('rule data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errors(['package p\nr if data[x].r']), [
    recursion('rule data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
});

test('origins: collections, builtins and rule values', () => {
  assert.deepEqual(errors(['package p\nr if { xs := ["p", "q"]; some x in xs; data[x].r }']), [
    recursion('rule data.p.r may be recursive: data.p.r -> data.p.r '
      + '(data[x].r refers to data.p.r if x is "p" (x is one of ["p", "q"]))'),
  ]);
  assert.deepEqual(errors(['package p\nr if { x := lower(input.x); data[x].r }']), [
    recursion('rule data.p.r may be recursive: data.p.r -> data.p.r '
      + '(data[x].r refers to data.p.r if x is "p" (x is computed by lower))'),
  ]);
  assert.deepEqual(errors(['package p\nroots := ["foo", "bar"]\nr if { some root in roots; data[root].r }']), [
    recursion('rule data.p.r may be recursive: data.p.r -> data.p.r '
      + '(data[root].r refers to data.p.r if root is "p" '
      + '(root comes from rule data.p.roots, whose value isn\'t known at compile time))'),
  ]);
});

test('earlier stages report first', () => {
  assert.deepEqual(errors(['package t\np := p if { x > 1 }']), [
    'rego_unsafe_var_error: var x is unsafe',
  ]);
  assert.deepEqual(errors(['package t\np := nosuchfn(1)\nq := q']), [
    'rego_type_error: undefined function nosuchfn',
  ]);
});
