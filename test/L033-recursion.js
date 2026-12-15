// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// The may-be messages with a collection and with `input.path` are OPA v1.23.0's documented
// examples; the rest follow the same graph reading.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

function errorsOf(modules, query = 'x := 1') {
  try {
    rego({ modules, query });
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    return err;
  }
  assert.fail('expected a recursion error');
}

const recursive = (modules, message, query) => {
  const err = errorsOf(modules, query);
  assert.equal(err.code, 'rego_recursion_error');
  assert.equal(err.message, message);
  return err;
};

const compiles = (modules, query = 'x := 1') => {
  assert.equal(typeof checkRecursion, 'function');
  return JSON.parse(rego({ modules, query }));
};

test('self, mutual and longer cycles, every rule on the cycle reported', () => {
  recursive(['package t\np := p'], 'rule data.t.p is recursive: data.t.p -> data.t.p');
  const mutual = recursive(
    ['package policy\nrule_a := rule_b\nrule_b := rule_a'],
    'rule data.policy.rule_b is recursive: data.policy.rule_b -> data.policy.rule_a -> data.policy.rule_b',
  );
  assert.deepEqual(mutual.errors.map((e) => e.message), [
    'rule data.policy.rule_b is recursive: data.policy.rule_b -> data.policy.rule_a -> data.policy.rule_b',
    'rule data.policy.rule_a is recursive: data.policy.rule_a -> data.policy.rule_b -> data.policy.rule_a',
  ]);
  // A three-cycle is refused at compile time even when the query never reads it.
  const three = recursive(
    ['package t\np := q\nq := r\nr := p'],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r',
  );
  assert.equal(three.errors.length, 3);
  const two = recursive(
    ['package t\np := p\nq := q'],
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  );
  assert.equal(two.errors.length, 2);
  // A rule that only leads into a cycle is not itself reported.
  const diamond = recursive(
    ['package t\np := q\nq := r\nr := q'],
    'rule data.t.r is recursive: data.t.r -> data.t.q -> data.t.r',
  );
  assert.deepEqual(diamond.errors.map((e) => e.message), [
    'rule data.t.r is recursive: data.t.r -> data.t.q -> data.t.r',
    'rule data.t.q is recursive: data.t.q -> data.t.r -> data.t.q',
  ]);
});

test('functions, partial rules, else chains and cross-module cycles', () => {
  recursive(
    ['package t\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'],
    'rule data.t.h is recursive: data.t.h -> data.t.f -> data.t.g -> data.t.h',
  );
  recursive(
    ['package t\np contains q\nq contains p'],
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
  );
  recursive(
    ['package t\np := 1 if { false } else := q if { true }\nq := p'],
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
  );
  recursive(
    ['package a\np := data.b.q', 'package b\nq := data.a.p'],
    'rule data.b.q is recursive: data.b.q -> data.a.p -> data.b.q',
  );
  recursive(
    ['package t\np.q := data.t.p'],
    'rule data.t.p.q is recursive: data.t.p.q -> data.t.p.q',
  );
  // Near twins that compile: a chain, a descendant read, a sibling package read.
  compiles(['package t\np := q\nq := r\nr := 1'], 'data.t.p');
  compiles(['package t\np := data.t.q.r\nq := {"r": 1}'], 'data.t.p');
  compiles(['package t\np := data.u.q'], 'x := 1');
});

test('refs that stop above rules read every rule under them', () => {
  recursive(['package t\np := data'], 'rule data.t.p is recursive: data.t.p -> data.t.p');
  recursive(
    ['package a.b.c\np := data.a.b'],
    'rule data.a.b.c.p is recursive: data.a.b.c.p -> data.a.b.c.p',
  );
  recursive(
    ['package t\np := [x | x := data.t.p]'],
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  );
  recursive(
    ['package t\np if { not q }\nq if { not p }'],
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
  );
  // A `with` target is replaced, not read; its value is read.
  compiles(['package t\np := 1 if { true with data.t.p as 2 }'], 'data.t.p');
  recursive(
    ['package t\np := 1 if { q with input as data.t.p }\nq := p'],
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
  );
});

test('dynamic segments are may-be, explained by the values that close the cycle', () => {
  recursive(
    ['package policy\nrule := data[input.path]'],
    'rule data.policy.rule may be recursive: data.policy.rule -> data.policy.rule '
      + '(data[input.path] refers to data.policy.rule if input.path is "policy")',
  );
  recursive(
    ['package policy\ndeny contains message if {\n'
      + 'some name in ["policy", "other"]\nsome message in data[name].deny\n}'],
    'rule data.policy.deny may be recursive: data.policy.deny -> data.policy.deny '
      + '(data[name].deny refers to data.policy.deny if name is "policy" '
      + '(name is one of ["policy", "other"]))',
  );
  recursive(
    ['package t\np := data[x].p'],
    'rule data.t.p may be recursive: data.t.p -> data.t.p (data[x].p refers to data.t.p if x is "t")',
  );
  recursive(
    ['package t\np[1] := y if { x := count([1]); y := data.t.p[x] }'],
    'rule data.t.p[1] may be recursive: data.t.p[1] -> data.t.p[1] '
      + '(data.t.p[x] refers to data.t.p[1] if x is 1)',
  );
});

test('a segment pinned away from the cycle makes no edge', () => {
  compiles(['package t\np := y if { some x in ["a", "b"]; y := data.t[x] }\na := 1\nb := 2']);
  compiles(['package t\np := y if { x := "q"; y := data.t[x] }\nq := 1'], 'data.t.p');
  compiles(['package t\np := y if { x = "q"; z := x; y := data.t[z] }\nq := 1'], 'data.t.p');
  compiles(['package t\np := data.t[count([1])]'], 'x := 1');
  compiles(['package t\np := y if { x := count([1]); y := data.t[x] }'], 'x := 1');
  compiles(['package t\np[1] := data.t.p[1.0]'], 'x := 1');
  // The same shapes landing on the rule are still refused.
  recursive(
    ['package t\np := y if { x := "p"; y := data.t[x] }'],
    'rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")',
  );
  recursive(
    ['package t\np[1] := data.t.p[1]'],
    'rule data.t.p[1] is recursive: data.t.p[1] -> data.t.p[1]',
  );
});

test('stage order: earlier compile errors first, recursion before types and query safety', () => {
  const first = (modules, query = 'x := 1') => errorsOf(modules, query);
  assert.equal(first(['package t\np := p\nq := y if { y := 1; y := 2 }']).message, 'var y assigned above');
  assert.equal(first(['package t\np := p\np contains 1']).message, 'conflicting rules data.t.p found');
  assert.equal(first(['package t\np := p\nq := no_such(1)']).message, 'undefined function no_such');
  assert.equal(first(['package t\np := q\nq := p\nr := x']).code, 'rego_unsafe_var_error');
  assert.equal(
    first(['package t\np := p\nq := count(1)']).message,
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  );
  assert.equal(
    first(['package t\np := p'], 'z := x').message,
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  );
});
