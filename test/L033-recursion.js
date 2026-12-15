// L033-recursion: Recursion: rules and functions that depend on themselves, rego_recursion_error
// (DESIGN.md "Compile stages" and "Errors"). The modules stage already refuses a rule reading
// itself and two rules reading each other; this leaf's stage refuses every longer cycle, queried
// or not, in OPA v1.23.0's words. Expected messages are OPA's, letter for letter.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'x := 1') => rego({ modules, query });

function recursionError(modules, message, query) {
  assert.throws(() => run(modules, query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_recursion_error', message]);
    return true;
  });
}

test('a cycle of three or more rules is refused, queried or not', () => {
  const three = ['package test\np := q\nq := r\nr := p'];
  const message = 'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p';
  recursionError(three, message);
  recursionError(three, message, 'x := data.test.p');
  recursionError(
    ['package test\na := b\nb := c\nc := d\nd := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d -> data.test.a',
  );
  // The cycle need not hold the first rule defined, and one definition of several may close it.
  recursionError(
    ['package test\ns := a\na := b\nb := c\nc := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.a',
  );
  recursionError(
    ['package test\np := 1\np := q\nq := r\nr := p'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
  // Under `not` a dependency is still a dependency.
  recursionError(
    ['package test\np if { not q }\nq if { not r }\nr if { not p }'],
    'rule data.test.p is recursive: data.test.p -> data.test.q -> data.test.r -> data.test.p',
  );
});

test('functions are rules of the graph, alone and mixed with rules', () => {
  recursionError(
    ['package test\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f',
  );
  recursionError(
    ['package test\nf(x) if { g(x) }\ng(x) if { h(x) }\nh(x) if { f(x) }'],
    'rule data.test.f is recursive: data.test.f -> data.test.g -> data.test.h -> data.test.f',
  );
  recursionError(
    ['package test\np := f(1)\nf(x) := q\nq := p'],
    'rule data.test.p is recursive: data.test.p -> data.test.f -> data.test.q -> data.test.p',
  );
  recursionError(
    ['package test\nf(x) := p\np := q\nq := f(1)'],
    'rule data.test.f is recursive: data.test.f -> data.test.p -> data.test.q -> data.test.f',
  );
});

test('a ref that only may read a rule makes the cycle a may-be cycle, explained', () => {
  recursionError(
    ['package test\na := b\nb := c\nc := data.test.d[x]\nd.a := a'],
    'rule data.test.a may be recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d.a'
      + ' -> data.test.a (data.test.d[x] refers to data.test.d.a if x is "a")',
  );
  // A segment that is no variable is explained by nothing.
  recursionError(
    ['package test\na := b\nb := c\nc := data.test.d[count([1])]\nd.a := a'],
    'rule data.test.a may be recursive: data.test.a -> data.test.b -> data.test.c -> data.test.d.a'
      + ' -> data.test.a',
  );
});

test('refs above and below a rule, and across packages, are dependencies', () => {
  recursionError(
    ['package test\na := data.test.b.x\nb := data.test.c\nc := data.test.a.y'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.a',
  );
  recursionError(
    ['package test\na := data.test.b\nb.c := d\nd := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.b.c -> data.test.d -> data.test.a',
  );
  recursionError(
    ['package a\np := data.b.q', 'package b\nq := data.c.r', 'package c\nr := data.a.p'],
    'rule data.a.p is recursive: data.a.p -> data.b.q -> data.c.r -> data.a.p',
  );
  recursionError(
    ['package test\nimport data.other.q\np := q', 'package other\nq := r', 'package other\nr := data.test.p'],
    'rule data.test.p is recursive: data.test.p -> data.other.q -> data.other.r -> data.test.p',
  );
});

test('the first cycle in definition order is the one reported', () => {
  recursionError(
    ['package test\na := b\nb := c\nc := a\np := q\nq := r\nr := p'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.c -> data.test.a',
  );
  // Of two paths around one cycle, the one whose first step is defined first.
  recursionError(
    ['package test\na := b\na := c\nb := d\nc := d\nd := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.b -> data.test.d -> data.test.a',
  );
  recursionError(
    ['package test\na := c\na := b\nb := d\nc := d\nd := a'],
    'rule data.test.a is recursive: data.test.a -> data.test.c -> data.test.d -> data.test.a',
  );
});

test('near twins that compile: a diamond, a chain, a function called twice', () => {
  const diamond = ['package test\na := b + c\nb := d + 1\nc := d + 2\nd := 10'];
  assert.equal(
    run(diamond, 'x := data.test.a'),
    '[{"bindings":{"x":23},"expressions":[{"text":"x := data.test.a","value":true}]}]',
  );
  const chain = ['package test\na := b\nb := c\nc := d\nd := e\ne := 7\nf := c'];
  assert.equal(
    run(chain, 'x := data.test.a'),
    '[{"bindings":{"x":7},"expressions":[{"text":"x := data.test.a","value":true}]}]',
  );
  const twice = ['package test\nf(x) := x + 1\np := f(1) + f(2)'];
  assert.equal(
    run(twice, 'x := data.test.p'),
    '[{"bindings":{"x":5},"expressions":[{"text":"x := data.test.p","value":true}]}]',
  );
  // Reading under a rule, and a variable segment over base data alone, are no cycle.
  const under = ['package test\np := data.test.q.r\nq := {"r": 5}'];
  assert.equal(
    run(under, 'x := data.test.p'),
    '[{"bindings":{"x":5},"expressions":[{"text":"x := data.test.p","value":true}]}]',
  );
  assert.equal(run(['package test\np := data.base[x]\nq := p'], 'x := data.test.p'), '[]');
  // A `with` target is replaced, not read.
  assert.equal(run(['package test\np if { q with data.test.r as 1 }\nq := true\nr := p']), run(['package test\ns := 1']));
});
