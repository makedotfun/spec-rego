// L033-recursion: rules and functions that depend on themselves. Expected messages are OPA
// v1.23.0's, letter for letter; a program that compiles is answered through its query.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function outcome(modules, query = '1') {
  try {
    return JSON.parse(rego({ modules: Array.isArray(modules) ? modules : [modules], query }))
      .map((row) => row.expressions.map((e) => e.value));
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
}

test('a rule that reads itself, data whole, and its package', () => {
  assert.equal(outcome('package policy\nrule_a := rule_a'),
    'rego_recursion_error: rule data.policy.rule_a is recursive: data.policy.rule_a -> data.policy.rule_a');
  assert.equal(outcome('package policy\nrule := data'),
    'rego_recursion_error: rule data.policy.rule is recursive: data.policy.rule -> data.policy.rule');
  assert.equal(outcome('package test\np := data.test.p.x.y'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('cycles through other rules and functions, the first error by place', () => {
  assert.equal(outcome('package test\np := q\nq := r\nr := p'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p');
  assert.equal(outcome('package test\nf(x) := g(x)\ng(x) := f(x)'),
    'rego_recursion_error: rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.f');
  assert.equal(outcome(['package b\nq := data.a.p', 'package a\np := data.b.q']),
    'rego_recursion_error: rule data.b.q is recursive: data.b.q -> data.a.p -> data.b.q');
});

test('a dynamic ref may be recursive, and says what would close the cycle', () => {
  assert.equal(outcome('package policy\nrule := data[input.path]'),
    'rego_recursion_error: rule data.policy.rule may be recursive: data.policy.rule -> data.policy.rule '
    + '(data[input.path] refers to data.policy.rule if input.path is "policy")');
  assert.equal(outcome('package test\np if { x = input.a; data[x].p }'),
    'rego_recursion_error: rule data.test.p may be recursive: data.test.p -> data.test.p '
    + '(data[x].p refers to data.test.p if x is "test" (x comes from input.a))');
  assert.equal(outcome('package test\nf(x) := data[x].f'),
    'rego_recursion_error: rule data.test.f may be recursive: data.test.f -> data.test.f '
    + '(data[x].f refers to data.test.f if x is "test" (x is an argument of data.test.f))');
});

test('a variable bound to known constants narrows the ref it is read in', () => {
  assert.deepEqual(outcome('package test\np if { x := "other"; data[x].p }'), [[1]]);
  assert.deepEqual(outcome('package test\np if { x = ["a", "b"][_]; data[x].p }'), [[1]]);
  assert.equal(outcome('package test\np if { x := "test"; data[x].p }'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
  assert.equal(outcome('package policy\ndeny contains message if { some name in ["policy", "other"]; some message in data[name].deny }'),
    'rego_recursion_error: rule data.policy.deny may be recursive: data.policy.deny -> data.policy.deny '
    + '(data[name].deny refers to data.policy.deny if name is "policy" (name is one of ["policy", "other"]))');
});

test('a variable the ref enumerates selects the rule outright', () => {
  assert.equal(outcome('package test\np if { data[x].p }'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
  assert.equal(outcome('package test\np if { data[_].p }'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
});

test('conditions past what a message spells out, and a term needing two values', () => {
  assert.equal(outcome('package a.b\np if { x = input.a; y = input.b; z = input.c; data[x][y][z] }'),
    'rego_recursion_error: rule data.a.b.p may be recursive: data.a.b.p -> data.a.b.p (data[x][y][z] could refer to data.a.b.p)');
  assert.equal(outcome('package test\np if { x = input.a; data[x][x] }'),
    'rego_recursion_error: rule data.test.p may be recursive: data.test.p -> data.test.p (data[x][x] could refer to data.test.p)');
});

test('else clauses, comprehensions and general ref heads', () => {
  assert.equal(outcome('package test\np := 1 if { input.a } else := p if { input.b }'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
  assert.equal(outcome('package test\np := [y | y := data.test.p]'),
    'rego_recursion_error: rule data.test.p is recursive: data.test.p -> data.test.p');
  assert.deepEqual(outcome('package play\np[x].foo.bar := 1 if { x := input.k }\n'
    + 'p[x].foo.baz := data.play.p[input.k].foo.bar if { x := input.k }'), [[1]]);
});

test('near twins that compile, and earlier errors first', () => {
  assert.deepEqual(outcome('package test\np := data.test.q\nq := 1', 'data.test.p'), [[1]]);
  assert.deepEqual(outcome('package test\np := data.children[input.path]'), [[1]]);
  assert.equal(outcome('package test\np if { data.test.p; x > 1 }'), 'rego_unsafe_var_error: var x is unsafe');
  assert.equal(outcome('package test\np := p\np contains 1'),
    'rego_type_error: conflicting rules data.test.p found');
});
