// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.s') => rego({ modules: Array.isArray(modules) ? modules : [modules], query });
const recursive = (modules, query, message) => assert.throws(
  () => run(modules, query),
  (err) => err.code === 'rego_recursion_error' && err.message === message,
);

test('a cycle of three rules is a compile error even when nothing queries it', () => {
  recursive('package test\np := q\nq := r\nr := p\ns := 1', 'data.test.s',
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p');
});

test('a cycle of three functions', () => {
  recursive('package test\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)\ns := 1', 'data.test.s',
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f');
});

test('the cycle is named from its first rule in source order', () => {
  recursive('package test\nc := a\na := b\nb := c\ns := 1', 'data.test.s',
    'rule data.test.c is recursive: data.test.c -> data.test.a -> data.test.b -> data.test.c');
});

test('a diamond is not recursive', () => {
  assert.match(run('package test\np := q + r\nq := s\nr := s\ns := 1', 'data.test.p'), /"value":2/);
});

test('recursion is reported before a type error, after an undefined function', () => {
  recursive('package test\np := q + "a"\nq := r\nr := p', 'data.test.p',
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p');
  assert.throws(
    () => run('package test\np := q\nq := r\nr := p\ns := nosuchfn(1)'),
    (err) => err.code === 'rego_type_error' && err.message === 'undefined function nosuchfn',
  );
});

test('a with target is replaced, not read', () => {
  assert.match(run('package test\np := 1 if { true with data.test.p as 2 }', 'data.test.p'), /"value":1/);
});
