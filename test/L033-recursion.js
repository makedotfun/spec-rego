// L033-recursion: rules and functions that depend on themselves are refused at compile time,
// however long the cycle and whether or not the query demands the rule. Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The recursion error `modules` raise under a query that demands none of them, by code and
// whole message.
const recursive = (modules, message) => {
  assert.throws(() => rego({ modules, query: 'x := 1' }), (err) => {
    assert.equal(err.code, 'rego_recursion_error');
    assert.equal(err.message, message);
    return true;
  });
};

test('a rule that reads itself, and two that read each other', () => {
  recursive(
    ['package test\np := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
  recursive(
    ['package test\np := data.test.q\nq := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.p',
  );
});

test('a cycle through three rules is refused even when nothing demands it', () => {
  recursive(
    ['package test\np := data.test.q\nq := data.test.r\nr := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
});

test('a longer cycle, reported from the first rule on it in source order', () => {
  recursive(
    ['package test\nr := data.test.p\nq := data.test.r\np := data.test.q\n'],
    'rule data.test.r is recursive: data.test.r -> data.test.p -> data.test.q -> data.test.r',
  );
  recursive(
    ['package test\na := data.test.b\nb := data.test.c\nc := data.test.d\nd := data.test.a\n'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d -> data.test.a',
  );
});

test('functions that call each other in a cycle', () => {
  recursive(
    ['package test\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)\n'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f',
  );
});

test('a cycle through partial rules, an else chain and a comprehension', () => {
  recursive(
    ['package test\np contains data.test.q\nq contains data.test.r\nr contains data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
  recursive(
    ['package test\np := 1 if { false } else := data.test.q if { true }\nq := data.test.r\nr := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
  recursive(
    ['package test\np := [data.test.q | true]\nq := data.test.r\nr := data.test.p\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
});

test('a cycle one of whose edges is a may-be edge', () => {
  recursive(
    ['package test\np := data.test.q\nq := data.test.r\nr := data[x].p\n'],
    'rule data.test.p may be recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p'
      + ' (data[x].p refers to data.test.p if x is "test")',
  );
});

test('reading the whole package, or the whole document, reads the rule itself', () => {
  recursive(
    ['package test\np := data.test\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
  recursive(
    ['package test\np := data\n'],
    'rule data.test.p is recursive: data.test.p -> data.test.p',
  );
});

test('an acyclic graph, a diamond and a with target compile and evaluate', () => {
  assert.equal(
    rego({
      modules: ['package test\np := data.test.q + data.test.r\nq := data.test.s\nr := data.test.s\ns := 1\n'],
      query: 'data.test.p = x',
    }),
    '[{"bindings":{"x":2},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
  assert.equal(
    rego({
      modules: ['package test\np := 1 if { true with data.test.p as 2 }\n'],
      query: 'data.test.p = x',
    }),
    '[{"bindings":{"x":1},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
});
