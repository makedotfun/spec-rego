// L019-virtual-docs: virtual documents and variables in refs over the rule tree. Expected outcomes are
// OPA v1.23.0's; rows are compared as a set of bindings.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (arg) => JSON.parse(rego(arg)).map((row) => JSON.stringify(row.bindings ?? {})).sort();
const check = (arg, expected) => assert.deepEqual(bindings(arg), expected.map((row) => JSON.stringify(row)).sort());

const nested = ['package a.b\np := 1\nq := 2\n', 'package a.c\np := 3\n'];

test('a package is an object of its rules', () => {
  check({ modules: nested, query: 'data.a = v' }, [{ v: { b: { p: 1, q: 2 }, c: { p: 3 } } }]);
});

test('a variable ranges over nested packages', () => {
  check({ modules: nested, query: 'data.a[x] = v' }, [{ v: { p: 1, q: 2 }, x: 'b' }, { v: { p: 3 }, x: 'c' }]);
});

test('dynamic dispatch through a variable segment', () => {
  check({ modules: nested, query: 'data.a[x].p = v' }, [{ v: 1, x: 'b' }, { v: 3, x: 'c' }]);
});

test('two variable segments', () => {
  check(
    { modules: nested, query: 'data.a[x][y] = v' },
    [{ v: 1, x: 'b', y: 'p' }, { v: 2, x: 'b', y: 'q' }, { v: 3, x: 'c', y: 'p' }],
  );
});

test('a variable at the root', () => {
  check({ modules: ['package a.b\np := 1\n'], query: 'data[x].b.p = v' }, [{ v: 1, x: 'a' }]);
});

test('ref heads nest in the extent', () => {
  check(
    { modules: ['package a\np.q := 1\np.r.s := 2\n'], query: 'data.a.p[x] = v' },
    [{ v: 1, x: 'q' }, { v: { s: 2 }, x: 'r' }],
  );
});

test('an empty package is present as an empty object', () => {
  check(
    { modules: ['package a.b\np := 1 if { false }\n', 'package a.c\nq := 2\n'], query: 'data.a[x] = v' },
    [{ v: {}, x: 'b' }, { v: { q: 2 }, x: 'c' }],
  );
});

test('an undefined complete rule is absent, an empty partial set is present', () => {
  check(
    { modules: ['package a\np := 1 if { false }\nq contains 1 if { false }\nr := 2\n'], query: 'data.a[x] = v' },
    [{ v: [], x: 'q' }, { v: 2, x: 'r' }],
  );
});

test('a function is absent from the extent', () => {
  check({ modules: ['package a.b\nf(x) := x\np := 1\n'], query: 'data.a.b[x] = v' }, [{ v: 1, x: 'p' }]);
});

test('a variable over a partial object beside a nested rule', () => {
  check(
    { modules: ['package a\np[x] := x if { x := ["m", "n"][_] }\nq.r := 1\n'], query: 'data.a[x] = v' },
    [{ v: { m: 'm', n: 'n' }, x: 'p' }, { v: { r: 1 }, x: 'q' }],
  );
});

test('a comprehension over nested packages', () => {
  check(
    { modules: ['package a\np := [k | data.b[k]]\n', 'package b.c\nq := 1\n', 'package b.d\nq := 2\n'], query: 'data.a.p = v' },
    [{ v: ['c', 'd'] }],
  );
});
