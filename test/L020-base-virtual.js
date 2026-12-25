// L020-base-virtual: base data and rules under one path (DESIGN.md "Documents"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const modules = [
  'package m.n\np := 1\nb := 2\ns contains 1\no.k := 3\nf(x) := x\nu := 1 if false\ndefault d := 4\n',
  'package m.o.q\nr := data.m.o.base\n',
  'package t\nall := data.m\nkeys := [k | data.m.n[k]]\nones := [[x, y] | data.m[x][y] == 1]\n',
];
const data = '{"m": {"a": 1, "n": {"a": 77, "z": {"y": 1}}, "o": {"base": {"v": 1}, "q": {"w": 0}}}, "w": [5, 6]}';
const rows = (query) => JSON.parse(rego({ modules, data, query }));
const valueOf = (query) => rows(query)[0]?.expressions[0].value;
const bound = (query) => Object.fromEntries(rows(query).map((row) => [row.bindings.x, row.expressions[0].value]));

const n = { a: 77, b: 2, d: 4, o: { k: 3 }, p: 1, s: [1], z: { y: 1 } };
const o = { base: { v: 1 }, q: { r: { v: 1 }, w: 0 } };

test('a package with the base document under it, merged at any depth', () => {
  assert.deepEqual(valueOf('data.m.n'), n);
  assert.deepEqual(valueOf('data.m.o'), o);
  assert.deepEqual(valueOf('data.m'), { a: 1, n, o });
  assert.deepEqual(valueOf('data.t.all'), { a: 1, n, o });
  assert.deepEqual(valueOf('data.w'), [5, 6]);
});

test('a variable takes the keys of both', () => {
  assert.deepEqual(bound('data.m.n[x]'), n);
  assert.deepEqual(bound('data.m[x]'), { a: 1, n, o });
  assert.deepEqual(bound('data.m.o[x].v'), { base: 1 });
  assert.deepEqual(bound('data.m[x].q.r'), { o: { v: 1 } });
  assert.deepEqual(bound('data.m.n[x]; x > "p"'), { s: [1], z: { y: 1 } });
  assert.deepEqual(valueOf('data.t.keys'), ['a', 'z', 'b', 'd', 'o', 'p', 's']);
  assert.deepEqual(valueOf('data.t.ones'), [['n', 'p']]);
});

test('ground segments, written, bound and evaluated', () => {
  assert.equal(valueOf('data.m.n.a'), 77);
  assert.equal(rows('k := "p"; data.m.n[k]')[0].expressions[1].value, 1);
  assert.equal(valueOf('data.m.n[["z"][0]].y'), 1);
  assert.deepEqual(rows('data.m.n.u'), []);
  assert.deepEqual(rows('k := "zz"; data.m.n[k]'), []);
});

test('an empty package and packages without base data', () => {
  const run = (query, base) => JSON.parse(rego({ modules: ['package a.b\n'], data: base, query }))
    .map((row) => row.expressions[0].value);
  assert.deepEqual(run('data.a', '{}'), [{ b: {} }]);
  assert.deepEqual(run('data.a[x]', '{}'), [{}]);
  assert.deepEqual(run('data.a', '{"a": {"b": {"k": 1}, "c": 2}}'), [{ b: { k: 1 }, c: 2 }]);
  assert.deepEqual(run('data', '{"a": 1}'), [{ a: 1 }]);
  assert.deepEqual(run('data.a[x]', '{"a": [1]}'), [{}, 1]);
});

test('an error of a rule stops only the refs that read it', () => {
  const twice = ['package a\nb := 1 if true\nb := 2 if true\nc := 1\n'];
  const run = (query) => rego({ modules: twice, data: '{"a": {"d": 1}}', query });
  assert.equal(JSON.parse(run('data.a.d'))[0].expressions[0].value, 1);
  assert.throws(() => run('data.a'), { code: 'eval_conflict_error' });
  assert.throws(() => run('data.a[x]'), { code: 'eval_conflict_error' });
});

const failure = (args) => {
  try {
    return rego(args);
  } catch ({ code, message }) {
    return `${code}: ${message}`;
  }
};
const taken = (path) => `rego_compile_error: conflicting rule for data path ${path} found`;

test('a rule may not stand where base data does, or below a value that is no object', () => {
  const run = (module, base, query = 'data') => failure({ modules: [module], data: base, query });
  assert.equal(run('package a.b\np := 1\n', '{"a": {"b": {"p": null}}}'), taken('a/b/p'));
  assert.equal(run('package a.b\np := 1\n', '{"a": [1, 2]}', '1'), taken('a/b/p'));
  assert.equal(run('package a\nf(x) := x\n', '{"a": {"f": 5}}'), taken('a/f'));
  assert.equal(run('package a\nb.c.d := 1\nb.c[x] := 2 if x := "v"\n', '{"a": {"b": {"c": {"d": 9}}}}'), taken('a/b/c'));
  assert.deepEqual(JSON.parse(run('package a\nb[1] := "one"\n', '{"a": {"b": {"1": "str"}}}', 'data.a.b["1"]'))[0].expressions[0].value, 'str');
  assert.deepEqual(JSON.parse(run('package a.b\np := 1\n', '{"a": {}}', 'data.a'))[0].expressions[0].value, { b: { p: 1 } });
});

test('a conflict with the data comes before the errors of later checks, in the order of the rules', () => {
  const run = (sources, base, query = 'data') => failure({ modules: sources, data: base, query });
  const both = '{"a": {"f": 1, "p": 2}}';
  assert.equal(run(['package a\nf(x) := x\np := 1\n'], both), taken('a/f'));
  assert.equal(run(['package a\np := 1\n', 'package a\nf(x) := x\n'], both), taken('a/p'));
  assert.equal(run(['package a\np := 1\nq := y\n'], both), taken('a/p'));
  assert.equal(run(['package a\np := 1\nq := y\n'], '{}'), 'rego_unsafe_var_error: var y is unsafe');
  assert.equal(run(['package a\nf(x) := x\n'], both, 'data.a.f'), taken('a/f'));
  assert.match(run(['package a\nf(x) := x\n'], '{}', 'data.a.f'), /^rego_type_error: function data\.a\.f used as reference/);
  const kinds = 'r := 1\nr contains 2\n';
  assert.equal(run([`package a\n${kinds}p := 1\n`], both), 'rego_type_error: conflicting rules data.a.r found');
  assert.equal(run([`package a\np := 1\n${kinds}`], both), taken('a/p'));
  assert.equal(run(['package a\nq := 1\np := 1\n', 'package a.q\nr := 1\n'], both),
    'rego_type_error: package a.q conflicts with rule q defined at module-0.rego:2');
  assert.match(run(['package a\nq := 1\ndefault p := 1\ndefault p := 2\n'], both), /^rego_type_error: multiple default rules data\.a\.p found/);
});

test('a key that is no string reads the base document beside the rules', () => {
  const run = (query, base) => failure({ modules: ['package a.b\np := 1\n'], data: base, query });
  assert.equal(run('data.a.b[1]', '{"a": {"b": {"z": 9}}}'), '[]');
  assert.equal(run('data.a[0]', '{}'), 'rego_type_error: undefined ref: data.a[0]');
  const empty = (query, base) => JSON.parse(rego({ modules: ['package a.b\n'], data: base, query })).map((row) => row.expressions[0].value);
  assert.deepEqual(empty('data.a[0]', '{"a": [1, 2]}'), [1]);
  assert.deepEqual(empty('data.a[0]', '{"a": {}}'), []);
  assert.match(run('data.a.b[1]; count(1)', '{}'), /^rego_type_error: count: invalid argument/);
});
