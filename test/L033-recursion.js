// L033-recursion: rules and functions that depend on themselves (DESIGN.md "Compile stages").
// Every expectation below was cross-checked against OPA v1.23.0's compiler tests for
// checkRecursion, its dynamic causes and its ref-variable narrowing.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { checkRecursion } from '../src/compiler/recursion.js';
import { rego } from '../src/index.js';

const errorsOf = (modules, query = 'data.__probe__') => {
  try {
    rego({ modules, query });
    return null;
  } catch (err) {
    assert.equal(err.name, 'RegoError');
    return err.errors.map((e) => `${e.code}: ${e.message}`);
  }
};

const rec = (message) => `rego_recursion_error: rule ${message}`;

test('self, mutual and longer cycles report every rule on the cycle', () => {
  assert.equal(typeof checkRecursion, 'function');
  assert.deepEqual(errorsOf(['package p\nr := r']), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errorsOf(['package rec\ns = true if { t }\nt = true if { s }']), [
    rec('data.rec.s is recursive: data.rec.s -> data.rec.t -> data.rec.s'),
    rec('data.rec.t is recursive: data.rec.t -> data.rec.s -> data.rec.t'),
  ]);
  assert.deepEqual(
    errorsOf(['package rec\na = true if { b }\nb = true if { c }\nc = true if { d; e }\nd = true if { true }\ne = true if { a }']),
    [
      rec('data.rec.a is recursive: data.rec.a -> data.rec.b -> data.rec.c -> data.rec.e -> data.rec.a'),
      rec('data.rec.b is recursive: data.rec.b -> data.rec.c -> data.rec.e -> data.rec.a -> data.rec.b'),
      rec('data.rec.c is recursive: data.rec.c -> data.rec.e -> data.rec.a -> data.rec.b -> data.rec.c'),
      rec('data.rec.e is recursive: data.rec.e -> data.rec.a -> data.rec.b -> data.rec.c -> data.rec.e'),
    ],
  );
  // An acyclic near-twin compiles, and a cycle is refused even when the query never reads it.
  assert.equal(errorsOf(['package p\nr := s\ns := 1'], 'data.p.r'), null);
  assert.deepEqual(errorsOf(['package p\nr := s\ns := t\nt := s'], 'data.p.r'), [
    rec('data.p.s is recursive: data.p.s -> data.p.t -> data.p.s'),
    rec('data.p.t is recursive: data.p.t -> data.p.s -> data.p.t'),
  ]);
});

test('functions, else chains, comprehensions and every carry dependencies', () => {
  assert.deepEqual(errorsOf(['package f0\nfn(x) = y if { fn(x, y) }']), [
    rec('data.f0.fn is recursive: data.f0.fn -> data.f0.fn'),
  ]);
  assert.deepEqual(
    errorsOf(['package f1\nfoo(x) = y if { bar("buz", x, y) }\nbar(x, y) = z if { foo([x, y], z) }']),
    [
      rec('data.f1.foo is recursive: data.f1.foo -> data.f1.bar -> data.f1.foo'),
      rec('data.f1.bar is recursive: data.f1.bar -> data.f1.foo -> data.f1.bar'),
    ],
  );
  assert.deepEqual(errorsOf([`package rec9
else_self if { false } else if { else_self }
elsetop if { false } else = elsemid if { true }
elsemid if { false } else if { elsebottom }
elsebottom if { elsetop }`]), [
    rec('data.rec9.else_self is recursive: data.rec9.else_self -> data.rec9.else_self'),
    rec('data.rec9.elsetop is recursive: data.rec9.elsetop -> data.rec9.elsemid -> data.rec9.elsebottom -> data.rec9.elsetop'),
    rec('data.rec9.elsemid is recursive: data.rec9.elsemid -> data.rec9.elsebottom -> data.rec9.elsetop -> data.rec9.elsemid'),
    rec('data.rec9.elsebottom is recursive: data.rec9.elsebottom -> data.rec9.elsetop -> data.rec9.elsemid -> data.rec9.elsebottom'),
  ]);
  assert.deepEqual(
    errorsOf(['package rec5\nacp contains x if { acq[x] }\nacq contains x if { a = [true | acp[_]]; a[_] = x }']),
    [
      rec('data.rec5.acp is recursive: data.rec5.acp -> data.rec5.acq -> data.rec5.acp'),
      rec('data.rec5.acq is recursive: data.rec5.acq -> data.rec5.acp -> data.rec5.acq'),
    ],
  );
  assert.deepEqual(errorsOf([`package everymod
everyp if { every x in [true, false] { x; everyp } }
everyq contains 1 if { every x in everyq { x == 1 } }`]), [
    rec('data.everymod.everyp is recursive: data.everymod.everyp -> data.everymod.everyp'),
    rec('data.everymod.everyq is recursive: data.everymod.everyq -> data.everymod.everyq'),
  ]);
  assert.deepEqual(errorsOf(['package rec7\nprefix = true if { data.rec7 }']), [
    rec('data.rec7.prefix is recursive: data.rec7.prefix -> data.rec7.prefix'),
  ]);
  assert.deepEqual(errorsOf(['package rec8\ndataref = true if { data }']), [
    rec('data.rec8.dataref is recursive: data.rec8.dataref -> data.rec8.dataref'),
  ]);
});

test('general ref heads compare past the ground prefix', () => {
  assert.equal(errorsOf([`package test
p[x].foo.bar if { x := "a"; not p[x].foo.baz }
p[x].foo.baz if { x := "a"; false }`]), null);
  assert.equal(
    errorsOf(['package test\np[x].foo.bar.baz := 1 if { x := "a" }\np[x].qux := p["a"].foo.bar.baz if { x := "b" }']),
    null,
  );
  assert.deepEqual(errorsOf(['package test\np[x].foo.bar if { x := "a"; p[x].foo.bar }']), [
    rec('data.test.p[x].foo.bar is recursive: data.test.p[x].foo.bar -> data.test.p[x].foo.bar'),
  ]);
  assert.deepEqual(errorsOf(['package test\np[x].foo.bar if { x := "a"; p[x].foo }']), [
    rec('data.test.p[x].foo.bar is recursive: data.test.p[x].foo.bar -> data.test.p[x].foo.bar'),
  ]);
  assert.deepEqual(errorsOf([`package test
p[x].foo.bar if { x := "a"; q[x].baz }
q[x].baz if { x := "a"; p[x].foo.bar }`]), [
    rec('data.test.p[x].foo.bar is recursive: data.test.p[x].foo.bar -> data.test.q[x].baz -> data.test.p[x].foo.bar'),
    rec('data.test.q[x].baz is recursive: data.test.q[x].baz -> data.test.p[x].foo.bar -> data.test.q[x].baz'),
  ]);
  assert.deepEqual(errorsOf([`package test
results[id] := 1 if { id := "bar" }
results.foo := 2 if { final_allow }
final_allow if { results.foo == 3 }`]), [
    rec('data.test.results.foo is recursive: data.test.results.foo -> data.test.final_allow -> data.test.results.foo'),
    rec('data.test.final_allow is recursive: data.test.final_allow -> data.test.results.foo -> data.test.final_allow'),
  ]);
});

test('a variable term makes the cycle possible, with its cause', () => {
  assert.deepEqual(errorsOf(['package p\nr if { x := input.x; data[x].r }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[x].r refers to data.p.r if x is "p" (x comes from input.x))'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if data[input.x].r']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[input.x].r refers to data.p.r if input.x is "p")'),
  ]);
  assert.deepEqual(errorsOf(['package a.b\nr if { x := input.x; y := input.y; data[x][y].r }']), [
    rec('data.a.b.r may be recursive: data.a.b.r -> data.a.b.r (data[x][y].r refers to data.a.b.r if x is "a" (x comes from input.x) and y is "b" (y comes from input.y))'),
  ]);
  assert.deepEqual(errorsOf(['package a.b.c\nr if { x := input.x; y := input.y; z := input.z; data[x][y][z].r }']), [
    rec('data.a.b.c.r may be recursive: data.a.b.c.r -> data.a.b.c.r (data[x][y][z].r could refer to data.a.b.c.r)'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { x := input.a; data[x][x] }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[x][x] could refer to data.p.r)'),
  ]);
  assert.deepEqual(errorsOf(['package p\nf(x) := y if y := data[x].g\ng := f("q")']), [
    rec('data.p.f may be recursive: data.p.f -> data.p.g -> data.p.f (data[x].g refers to data.p.g if x is "p" (x is an argument of data.p.f))'),
    rec('data.p.g may be recursive: data.p.g -> data.p.f -> data.p.g (data[x].g in data.p.f refers to data.p.g if x is "p" (x is an argument of data.p.f))'),
  ]);
  assert.deepEqual(errorsOf(['package p\nq[x] := 1 if { data.p[x]; x = input.y }']), [
    rec('data.p.q[x] may be recursive: data.p.q[x] -> data.p.q[x] (data.p[x] refers to data.p.q[x] if x is "q" (x is a key of data.p.q[x]))'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { x := lower(input.x); data[x].r }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[x].r refers to data.p.r if x is "p" (x is computed by lower))'),
  ]);
  // An unbound variable, or a wildcard, enumerates: the cycle is outright.
  assert.deepEqual(errorsOf(['package p\nr if data[x].r']), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr contains x if { some x in data[_].r }']), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { data[x].r; x = input.x }']), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
});

test('bindings ahead of the ref narrow it to the values they allow', () => {
  assert.equal(errorsOf(['package p\nr if { some root in ["foo", "bar"]; data[root].r }']), null);
  assert.equal(errorsOf(['package p\nr if { some root in {"foo", "bar"}; data[root].r }']), null);
  assert.equal(errorsOf(['package p\nr if { some _, root in {"a": "foo", "b": "bar"}; data[root].r }']), null);
  assert.equal(errorsOf(['package p\nr if { root := "foo"; data[root].r }']), null);
  assert.equal(errorsOf(['package p\nroots := ["foo", "bar"]\nr if { data[["foo", "bar"][_]].r }']), null);
  assert.equal(errorsOf(['package p\nr if { roots := ["foo", "bar"]; some root in roots; data[root].r }']), null);
  assert.equal(errorsOf(['package p\nr := data[root].r if { root := "foo" }']), null);
  assert.deepEqual(errorsOf(['package p\nr if { some root in ["p", "bar"]; data[root].r }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[root].r refers to data.p.r if root is "p" (root is one of ["p", "bar"]))'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { xs := ["p", "q"]; some x in xs; data[x].r }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[x].r refers to data.p.r if x is "p" (x is one of ["p", "q"]))'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { root = roots[_]; data[root].r; roots = ["foo", "bar"] }']), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[root].r refers to data.p.r if root is "p")'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr if { x := "p"; data[x].r }']), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  const roots = Array.from({ length: 65 }, (_, i) => `"root${i}"`).join(', ');
  assert.deepEqual(errorsOf([`package p\nr if { some root in [${roots}]; data[root].r }`]), [
    rec('data.p.r may be recursive: data.p.r -> data.p.r (data[root].r could refer to data.p.r)'),
  ]);
});

test('recursion keeps its place among the other compile errors', () => {
  // Unsafe variables, conflicts and undefined functions are OPA's earlier stages.
  assert.deepEqual(errorsOf(['package p\nr := r if { x > 1 }'], 'data.p.r'), [
    'rego_unsafe_var_error: var x is unsafe',
  ]);
  assert.deepEqual(errorsOf(['package p\nr := r\nr contains 1'], 'data.p.r'), [
    'rego_type_error: conflicting rules data.p.r found',
  ]);
  assert.deepEqual(errorsOf(['package p\nr := nosuchfn(1) if { r }'], 'data.p.r'), [
    'rego_type_error: undefined function nosuchfn',
  ]);
  // Type errors are the stage after recursion; a query's unsafe variable comes after the modules.
  assert.deepEqual(errorsOf(['package p\nr := r + "a"'], 'data.p.r'), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  assert.deepEqual(errorsOf(['package p\nr := r'], 'x > 1'), [
    rec('data.p.r is recursive: data.p.r -> data.p.r'),
  ]);
  // A longer cycle, which the core's reduced check does not report, still precedes a type
  // error elsewhere in the modules and the query's own undefined-function, type and
  // declaration errors: OPA compiles the modules whole, recursion before types.
  const long = 'package p\na := 1 if { b == 1 }\nb := 1 if { c == 1 }\nc := 1 if { a == 1 }';
  const cycle = [
    rec('data.p.a is recursive: data.p.a -> data.p.b -> data.p.c -> data.p.a'),
    rec('data.p.b is recursive: data.p.b -> data.p.c -> data.p.a -> data.p.b'),
    rec('data.p.c is recursive: data.p.c -> data.p.a -> data.p.b -> data.p.c'),
  ];
  assert.deepEqual(errorsOf([`${long}\ns := 1 + "a"`], 'data.p.s'), cycle);
  assert.deepEqual(errorsOf([long], 'nosuchfn(1)'), cycle);
  assert.deepEqual(errorsOf([long], '1 + "a"'), cycle);
  assert.deepEqual(errorsOf([long], 'x := 1; x := 2'), cycle);
  assert.deepEqual(errorsOf([long], '1 := 2'), cycle);
  // The module errors OPA reports first still stand ahead of the cycle.
  assert.deepEqual(errorsOf([`${long}\ns := nosuchfn(1)`], 'data.p.s'), [
    'rego_type_error: undefined function nosuchfn',
  ]);
  assert.deepEqual(errorsOf([`${long}\ns := count(1, 2)`], 'data.p.s'), [
    'rego_type_error: count: arity mismatch',
  ]);
  assert.deepEqual(errorsOf([`${long}\ns := 1 if { x := 1; x := 2 }`], 'data.p.s'), [
    'rego_compile_error: var x assigned above',
  ]);
  assert.deepEqual(errorsOf([`${long}\ns := 1 if { 1 := 2 }`], 'data.p.s'), [
    'rego_compile_error: cannot assign to number',
  ]);
  // An assign inside an implicit and/or operand is the locals stage's refusal, ahead of
  // recursion and of any type error: the review must not replace it with the unsafe
  // variable its safety re-check would name, with or without a cycle.
  const logic = 'package p\nimport future.keywords.and\nimport future.keywords.or\n';
  for (const [body, word] of [
    ['s if { x := 1 and x == 1 }', 'and'],
    ['s if { true and x := 1 }', 'and'],
    ['s if { x := 1 or true }', 'or'],
    ['s if { false or x := 1 }', 'or'],
  ]) {
    assert.deepEqual(errorsOf([logic + body], 'data.p.s'), [
      `rego_compile_error: cannot assign vars inside implicit ${word} operand`,
    ]);
  }
  assert.deepEqual(errorsOf([`${logic}s if { x := 1 and true }\nt := 1 + "a"`], 'data.p.s'), [
    'rego_compile_error: cannot assign vars inside implicit and operand',
  ]);
  assert.deepEqual(errorsOf([`${logic}a if { x := 1 or b }\nb if { c }\nc if { a }`], 'data.p.a'), [
    'rego_compile_error: cannot assign vars inside implicit or operand',
  ]);
  // Where there is no cycle the review leaves the original refusal untouched: a query
  // declaration error stands even though a module body holds an unsafe variable.
  assert.deepEqual(errorsOf([`${logic}s if { x == 1 and true }`], 'y := 1; y := 2'), [
    'rego_compile_error: var y assigned above',
  ]);
});
