// L033-recursion: the recursion stage (DESIGN.md "Compile stages"). A cycle in the rule graph is
// a compile error even when the query never evaluates the rules, and every rule of the cycle
// gets its own error, as OPA reports them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.other') => rego({ modules, query });

function errorsOf(modules, query) {
  try {
    run(modules, query);
    return null;
  } catch (error) {
    return error;
  }
}

test('a rule that calls itself is a compile error without evaluating it', () => {
  const error = errorsOf(['package test\np if { p }']);
  assert.equal(error.code, 'rego_recursion_error');
  assert.deepEqual(error.errors, [{
    code: 'rego_recursion_error',
    message: 'rule data.test.p is recursive: data.test.p -> data.test.p',
  }]);
});

test('every rule of a cycle reports its own rotation, in rule order', () => {
  const error = errorsOf(['package test\np if { q }\nq if { p }']);
  assert.equal(error.code, 'rego_recursion_error');
  assert.deepEqual(error.errors.map((item) => item.message), [
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
    'rule data.test.q is recursive: data.test.q -> data.test.p -> data.test.q',
  ]);
});

test('a longer cycle is caught before evaluation', () => {
  const error = errorsOf(['package test\np if { q }\nq if { r }\nr if { s }\ns if { p }']);
  assert.equal(error.code, 'rego_recursion_error');
  assert.equal(error.errors.length, 4);
  assert.equal(error.errors[0].message,
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.s -> data.test.p');
});

test('functions that call themselves or each other are recursive too', () => {
  const self = errorsOf(['package test\nf(x) := f(x)']);
  assert.deepEqual(self.errors.map((item) => item.message), [
    'rule data.test.f is recursive: data.test.f -> data.test.f',
  ]);
  const mutual = errorsOf(['package test\nf(x) := g(x)\ng(x) := f(x)']);
  assert.deepEqual(mutual.errors.map((item) => item.message), [
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.f',
    'rule data.test.g is recursive: data.test.g -> data.test.f -> data.test.g',
  ]);
});

test('an explicit data ref closes the same cycle', () => {
  const error = errorsOf(['package test\np if { data.test.q }\nq if { data.test.p }']);
  assert.deepEqual(error.errors.map((item) => item.message), [
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
    'rule data.test.q is recursive: data.test.q -> data.test.p -> data.test.q',
  ]);
});

test('a local name shadows a rule and is not a cycle', () => {
  const modules = ['package test\nq := false\np if { q := true; q }'];
  assert.equal(run(modules, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
});

test('a chain without a cycle is not refused', () => {
  const modules = ['package test\np if { q }\nq if { r }\nr := true'];
  assert.equal(run(modules, 'data.test.p'), '[{"expressions":[{"text":"data.test.p","value":true}]}]');
});
