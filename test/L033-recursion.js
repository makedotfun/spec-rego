// L033-recursion: the recursion compile stage. Expectations follow OPA v1.23.0's recursion errors:
// every rule set on a cycle is reported, in reverse order of first appearance, a dynamic segment makes
// the cycle "may be recursive" with the condition that would close it, and a binding that narrows a
// dynamic segment away from the rule removes the edge.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

function errorsOf(modules, query = 'data.t.p', opts = {}) {
  try {
    rego({ modules, query, ...opts });
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    return err.errors;
  }
  assert.fail('expected a recursion error');
}

const messages = (modules, query, opts) => errorsOf(modules, query, opts).map((e) => e.message);

function value(modules, query = 'data.t.p', opts = {}) {
  return JSON.parse(rego({ modules, query, ...opts })).map((r) => r.expressions[0].value);
}

test('a rule that references itself, and mutual recursion in reverse order', () => {
  assert.equal(typeof checkRecursion, 'function');
  assert.deepEqual(messages(['package t\np := p']), [
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  ]);
  assert.deepEqual(messages(['package policy\nrule_a := rule_b\nrule_b := rule_a'], 'data.policy.rule_a'), [
    'rule data.policy.rule_b is recursive: data.policy.rule_b -> data.policy.rule_a -> data.policy.rule_b',
    'rule data.policy.rule_a is recursive: data.policy.rule_a -> data.policy.rule_b -> data.policy.rule_a',
  ]);
});

test('long cycles are compile errors even when nothing demands them', () => {
  assert.deepEqual(messages(['package t\np := q\nq := r\nr := s\ns := p\nok := 1'], 'data.t.ok'), [
    'rule data.t.s is recursive: data.t.s -> data.t.p -> data.t.q -> data.t.r -> data.t.s',
    'rule data.t.r is recursive: data.t.r -> data.t.s -> data.t.p -> data.t.q -> data.t.r',
    'rule data.t.q is recursive: data.t.q -> data.t.r -> data.t.s -> data.t.p -> data.t.q',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.r -> data.t.s -> data.t.p',
  ]);
  assert.deepEqual(
    messages(['package a\np := data.b.q', 'package b\nq := data.b.r\nr := data.a.p'], 'data.a.p')[0],
    'rule data.b.r is recursive: data.b.r -> data.a.p -> data.b.q -> data.b.r',
  );
});

test('functions that call themselves, and cycles through a function', () => {
  assert.deepEqual(messages(['package t\nf(x) := f(x)\nok := 1'], 'data.t.ok'), [
    'rule data.t.f is recursive: data.t.f -> data.t.f',
  ]);
  assert.deepEqual(messages(['package t\nf(x) := g(x)\ng(x) := f(x)'], 'data.t.f(1)'), [
    'rule data.t.g is recursive: data.t.g -> data.t.f -> data.t.g',
    'rule data.t.f is recursive: data.t.f -> data.t.g -> data.t.f',
  ]);
  assert.deepEqual(messages(['package t\np := f(1)\nf(x) := p']), [
    'rule data.t.f is recursive: data.t.f -> data.t.p -> data.t.f',
    'rule data.t.p is recursive: data.t.p -> data.t.f -> data.t.p',
  ]);
});

test('reading a whole document above the rule is recursion', () => {
  assert.deepEqual(messages(['package t\np := data']), [
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  ]);
  assert.deepEqual(messages(['package a.b\np := data.a'], 'data.a.b.p'), [
    'rule data.a.b.p is recursive: data.a.b.p -> data.a.b.p',
  ]);
  assert.deepEqual(messages(['package t\np.q := p'], 'data.t.p'), [
    'rule data.t.p.q is recursive: data.t.p.q -> data.t.p.q',
  ]);
});

test('a dynamic segment is may-be recursion, with the closing condition', () => {
  assert.deepEqual(messages(['package policy\nrule := data[input.path]'], 'data.policy.rule'), [
    'rule data.policy.rule may be recursive: data.policy.rule -> data.policy.rule'
    + ' (data[input.path] refers to data.policy.rule if input.path is "policy")',
  ]);
  assert.deepEqual(messages(['package t\np := data.t[x] if { x := "p" }']), [
    'rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")',
  ]);
  assert.deepEqual(
    messages(['package policy\ndeny contains message if {\n'
      + '  some name in ["policy", "other"]\n  some message in data[name].deny\n}'], 'data.policy.deny'),
    ['rule data.policy.deny may be recursive: data.policy.deny -> data.policy.deny'
      + ' (data[name].deny refers to data.policy.deny if name is "policy" (name is one of ["policy", "other"]))'],
  );
});

test('a binding that narrows a dynamic segment away removes the edge', () => {
  assert.deepEqual(value(['package t\np := data.t[x] if { x := "q" }\nq := 7']), [7]);
  assert.deepEqual(value(['package t\np := data[name].q if { some name in ["other"] }']), []);
  assert.deepEqual(value(['package t\np := data.other[x] if { x := "q" }\nq := 7']), []);
});

test('acyclic dependencies, diamonds and sibling reads are fine', () => {
  assert.deepEqual(value(['package t\np := q + r\nq := s\nr := s\ns := 1']), [2]);
  assert.deepEqual(value(['package t\np := data.t.q\nq := 3']), [3]);
  assert.deepEqual(value(['package t\nf(x) := x + 1\np := f(f(1))']), [3]);
});

test('independent cycles are each reported, last first', () => {
  assert.deepEqual(messages(['package t\na := a\nb := b'], 'data.t.a'), [
    'rule data.t.b is recursive: data.t.b -> data.t.b',
    'rule data.t.a is recursive: data.t.a -> data.t.a',
  ]);
});

test('stage order: safety and undefined functions report before recursion', () => {
  assert.deepEqual(errorsOf(['package t\np := p\nq := z']), [
    { code: 'rego_unsafe_var_error', message: 'var z is unsafe' },
  ]);
  assert.deepEqual(errorsOf(['package t\np := p\nq := no_such_fn(1)']), [
    { code: 'rego_type_error', message: 'undefined function no_such_fn' },
  ]);
});
