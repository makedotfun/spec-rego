// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// Message wording follows OPA v1.23.0's errors guide: `rule <ref> is recursive: <ref> -> ... -> <ref>`,
// `may be recursive` for a cycle through a dynamic ref segment, explained in parentheses; the later of two
// mutually recursive rules is reported first, and every rule on a cycle gets its own error.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

const value = (modules, query = 'data.t.p', opts = {}) => (
  JSON.parse(rego({ modules, query, ...opts })).map((r) => r.expressions[0].value)
);

// The errors of a program, as their messages in order; fails the test where it compiles.
function errors(modules, query = '1') {
  try {
    rego({ modules, query });
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, 'rego_recursion_error');
    return err.errors.map((e) => e.message);
  }
  assert.fail('expected a recursion error');
}

test('direct and mutual recursion, every rule on the cycle reported, later first', () => {
  assert.equal(typeof checkRecursion, 'function');
  assert.deepEqual(errors(['package t\np := p']), ['rule data.t.p is recursive: data.t.p -> data.t.p']);
  assert.deepEqual(errors(['package t\np := q\nq := p']), [
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.p',
  ]);
  assert.deepEqual(errors(['package t\np := p\nq := q']), [
    'rule data.t.q is recursive: data.t.q -> data.t.q',
    'rule data.t.p is recursive: data.t.p -> data.t.p',
  ]);
});

test('longer cycles are compile errors even where the query never reaches them', () => {
  assert.deepEqual(errors(['package t\np := q\nq := r\nr := p']), [
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r',
    'rule data.t.q is recursive: data.t.q -> data.t.r -> data.t.p -> data.t.q',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.r -> data.t.p',
  ]);
  assert.equal(errors(['package t\np := q\nq := r\nr := s\ns := p'])[0],
    'rule data.t.s is recursive: data.t.s -> data.t.p -> data.t.q -> data.t.r -> data.t.s');
  // A rule that only leads into a cycle is not itself recursive.
  assert.deepEqual(errors(['package t\na := b\nb := c\nc := b']), [
    'rule data.t.c is recursive: data.t.c -> data.t.b -> data.t.c',
    'rule data.t.b is recursive: data.t.b -> data.t.c -> data.t.b',
  ]);
  // Across packages, and through an import.
  assert.equal(errors(['package a\np := data.b.q', 'package b\nq := data.a.p\nr := q'])[0],
    'rule data.b.q is recursive: data.b.q -> data.a.p -> data.b.q');
  assert.equal(errors(['package t\nimport data.u.q\np := q', 'package u\nq := r\nr := data.t.p'])[0],
    'rule data.u.r is recursive: data.u.r -> data.t.p -> data.u.q -> data.u.r');
});

test('functions recurse through calls, rules, else and default', () => {
  assert.deepEqual(errors(['package t\nf(x) := f(x)']), ['rule data.t.f is recursive: data.t.f -> data.t.f']);
  assert.equal(errors(['package t\nf(x) := g(x)\ng(x) := h(x)\nh(x) := f(x)'])[0],
    'rule data.t.h is recursive: data.t.h -> data.t.f -> data.t.g -> data.t.h');
  assert.equal(errors(['package t\nf(x) := p\np := q\nq := f(1)'])[0],
    'rule data.t.q is recursive: data.t.q -> data.t.f -> data.t.p -> data.t.q');
  assert.equal(errors(['package t\nf(x) := 1 if { x > 0 } else := g(x)\ng(x) := h(x)\nh(x) := f(x)'])[0],
    'rule data.t.h is recursive: data.t.h -> data.t.f -> data.t.g -> data.t.h');
  assert.equal(errors(['package t\ndefault f(x) := 0\nf(x) := g(x) if { x > 0 }\ng(x) := h(x)\nh(x) := f(x)'])[0],
    'rule data.t.h is recursive: data.t.h -> data.t.f -> data.t.g -> data.t.h');
});

test('else, partial rules, ref heads, comprehensions, every, negation and with', () => {
  assert.equal(errors(['package t\np := 1 if { input.x } else := q\nq := r\nr := p'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np contains q\nq := r\nr := p'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np[k] := q if { k := "a" }\nq := r\nr := p'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np[x].q := r if { x := "a" }\nr := s\ns := p'])[0],
    'rule data.t.s is recursive: data.t.s -> data.t.p -> data.t.r -> data.t.s');
  assert.equal(errors(['package t\np := [x | x := q]\nq := r\nr := p'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np if { every x in [1] { x == q } }\nq := r\nr := p'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np if { not q }\nq if { not r }\nr if { not p }'])[0],
    'rule data.t.r is recursive: data.t.r -> data.t.p -> data.t.q -> data.t.r');
  assert.equal(errors(['package t\np := q if { q := 1 with input as r }\nq := 1\nr := s\ns := p'])[0],
    'rule data.t.s is recursive: data.t.s -> data.t.p -> data.t.r -> data.t.s');
});

test('refs above and below a rule, the package and data itself', () => {
  assert.deepEqual(errors(['package t\np.q := data.t.p']),
    ['rule data.t.p.q is recursive: data.t.p.q -> data.t.p.q']);
  assert.deepEqual(errors(['package t\np := data.t']), ['rule data.t.p is recursive: data.t.p -> data.t.p']);
  assert.deepEqual(errors(['package t\np := data']), ['rule data.t.p is recursive: data.t.p -> data.t.p']);
  assert.equal(errors(['package t\na.b.c := d\nd := e\ne := data.t.a'])[0],
    'rule data.t.e is recursive: data.t.e -> data.t.a.b.c -> data.t.d -> data.t.e');
  assert.deepEqual(value(['package t\np.q := 1\np.r := data.t.p.q'], 'data.t.p'), [{ q: 1, r: 1 }]);
  assert.deepEqual(value(['package t\np := {"q": 1}\nr := data.t.p.q'], 'data.t.r'), [1]);
});

test('non-recursive programs compile: diamonds, chains, several definitions', () => {
  assert.deepEqual(value(['package t\np := q + r\nq := s\nr := s\ns := 1']), [2]);
  assert.deepEqual(value(['package t\np := q\np := 2\nq := 2']), [2]);
  assert.deepEqual(value(['package t\nf(x) := g(x)\ng(x) := x + 1\np := f(1)']), [2]);
  assert.deepEqual(value(['package t\np := [q | q := r]\nr := 1']), [[1]]);
  // A comprehension-local name does not make the outer ref dynamic.
  assert.deepEqual(value(['package t\np := [x | x := "q"]\nq := 1']), [['q']]);
});

test('may-be recursion through a dynamic segment, explained', () => {
  assert.deepEqual(errors(['package t\np := data.t[x] if { x = input.k }']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")']);
  assert.deepEqual(errors(['package t\np := data.t[input.path]']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[input.path] refers to data.t.p if input.path is "p")']);
  assert.deepEqual(errors(['package t\np := data[x][y] if { x = input.a; y = input.b }']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p (data[x][y] refers to data.t.p if x is "t" and y is "p")']);
  assert.deepEqual(errors(['package t\np := data.t[_]']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p']);
  assert.equal(errors(['package t\np := q\nq := data.t[x] if { x = input.k }'])[0],
    'rule data.t.q may be recursive: data.t.q -> data.t.p -> data.t.q (data.t[x] refers to data.t.p if x is "p")');
  // A certain cycle is reported over a may-be one.
  assert.deepEqual(errors(['package t\np := data.t[x] if { x = input.k }\np := q\nq := p']), [
    'rule data.t.q is recursive: data.t.q -> data.t.p -> data.t.q',
    'rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.p',
  ]);
});

test('known values narrow a dynamic segment', () => {
  assert.deepEqual(value(['package t\np := data.t[x] if { x = "q" }\nq := 1']), [1]);
  assert.deepEqual(value(['package t\np := data.t[x] if { x := "q" }\nq := 1']), [1]);
  assert.deepEqual(value(['package t\np := data.t[x] if { some x in ["q"] }\nq := 1']), [1]);
  assert.deepEqual(errors(['package t\np := data.t[x] if { some x in ["p", "q"] }\nq := 1']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p" (x is one of ["p", "q"]))']);
  // A binding behind the ref in the body does not narrow it.
  assert.deepEqual(errors(['package t\np := y if { y := data.t[x]; x = "q" }\nq := 1']),
    ['rule data.t.p may be recursive: data.t.p -> data.t.p (data.t[x] refers to data.t.p if x is "p")']);
  // A builtin whose result type cannot be the segment rules the edge out; one that can, may-be.
  assert.deepEqual(value(['package t\np := 1 if { count([1]) == 1 }']), [1]);
  assert.deepEqual(errors(['package t\np[1] := data.t.p[count([1])]']),
    ['rule data.t.p[1] may be recursive: data.t.p[1] -> data.t.p[1] (data.t.p[count([1])] refers to data.t.p[1] if count([1]) is 1)']);
});

test('stage order: safety, conflicts and undefined functions first, types after', () => {
  const code = (modules, query = '1') => {
    try {
      rego({ modules, query });
    } catch (err) {
      return [err.code, err.message];
    }
    return null;
  };
  assert.deepEqual(code(['package t\np := q\nq := r\nr := p\ns := x']),
    ['rego_unsafe_var_error', 'var x is unsafe']);
  assert.deepEqual(code(['package t\np := p\np contains 1']),
    ['rego_type_error', 'conflicting rules data.t.p found']);
  assert.deepEqual(code(['package t\np := q\nq := r\nr := p\ns := nosuch(1)']),
    ['rego_type_error', 'undefined function nosuch']);
  assert.equal(code(['package t\np := q\nq := r\nr := p\ns := 1 + "a"'])[0], 'rego_recursion_error');
  assert.equal(code(['package t\np := p'], 'z := x')[0], 'rego_recursion_error');
});
