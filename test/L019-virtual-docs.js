// L019-virtual-docs: a package as an object (its extent), variables in refs over the rule tree, dynamic dispatch
// (DESIGN.md "Rules and documents"). Expected outcomes are OPA v1.23.0's: an undefined rule and a function stand
// in no extent, children are read in key order, a ground segment reads no sibling, a variable segment reads the
// whole extent, and base data under a package merges into it.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const rows = (query, extra) => JSON.parse(run(query, extra)).map((row) => row.bindings ?? {});
const one = (query, extra) => assert.deepEqual(rows(query, extra), [JSON.parse(extra.expect)]);
const fails = (query, code, message, extra = {}) => assert.throws(
  () => run(query, extra),
  (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  },
);

const pkg = 'package test\n\na := 1\n\nb := 2 if { false }\n\nc contains 3\n\nc contains 4\n\nd[k] := 5 if { k := "x" }\n\nf(x) := x + 1\n\ndefault g := 9\n\ng := 10 if { false }\n';

test('a package is the object of its defined rules; undefined rules and functions are absent', () => {
  one('data.test = x', { modules: [pkg], expect: '{"x":{"a":1,"c":[3,4],"d":{"x":5},"g":9}}' });
  one('data = x', { modules: [pkg], expect: '{"x":{"test":{"a":1,"c":[3,4],"d":{"x":5},"g":9}}}' });
  assert.deepEqual(rows('data.test.b = x', { modules: [pkg] }), []);
  assert.deepEqual(rows('k := "f"; data.test[k] = x', { modules: [pkg] }), []);
});

test('an empty package, and a package of undefined rules, is an empty object', () => {
  one('data.empty = x', { modules: ['package empty\n'], expect: '{"x":{}}' });
  one('data.test = x', {
    modules: ['package test\n\ns contains 1 if { false }\n\no[k] := 1 if { k := "a"; false }\n\na := 1 if { false }\n'],
    expect: '{"x":{"o":{},"s":[]}}',
  });
  one('data.test = x', { modules: ['package test\n\ndefault f(x) := 1\n\ndefault g := 2\n'], expect: '{"x":{"g":2}}' });
});

test('variables in refs range over the rule tree, nested packages included', () => {
  const modules = ['package a.b\n\np := 1\n', 'package a.c\n\nq := 2\n'];
  assert.deepEqual(rows('data.a[k] = v', { modules }), [{ k: 'b', v: { p: 1 } }, { k: 'c', v: { q: 2 } }]);
  assert.deepEqual(rows('data[k] = v', { modules }), [{ k: 'a', v: { b: { p: 1 }, c: { q: 2 } } }]);
  assert.deepEqual(rows('data[k][j][i] = v', { modules }),
    [{ i: 'p', j: 'b', k: 'a', v: 1 }, { i: 'q', j: 'c', k: 'a', v: 2 }]);
  assert.deepEqual(rows('data.test[k] = v', { modules: ['package test\n\nb.x := 1\n\nb.y := 2\n\na.z := 3\n'] }),
    [{ k: 'a', v: { z: 3 } }, { k: 'b', v: { x: 1, y: 2 } }]);
});

test('dynamic dispatch: a segment term names the child it evaluates to', () => {
  one('k := "a"; data.test[k] = x', { modules: [pkg], expect: '{"k":"a","x":1}' });
  one('data[input.k][input.j] = x', { modules: [pkg], input: '{"k":"test","j":"a"}', expect: '{"x":1}' });
  one('data.test.p = x', {
    modules: ['package test\n\np := a[b].c if { b := "b" }\n\na.b.c := "C"\n\na.x.d := "D"\n'],
    expect: '{"x":"C"}',
  });
});

test('non-string ground heads stand in the extent under their keys', () => {
  one('data.test = x', {
    modules: ['package test\n\np[1] := "one"\n\np[true] := "yes"\n\np[null] := "nil"\n'],
    expect: '{"x":{"p":{"1":"one","null":"nil","true":"yes"}}}',
  });
  assert.deepEqual(rows('data.test.p[k] = v', { modules: ['package test\n\np.q.r := 1\n\np.t := 3\n'] }),
    [{ k: 'q', v: { r: 1 } }, { k: 't', v: 3 }]);
});

test('children are read in key order, so the first error of an extent is at its smallest key', () => {
  const modules = ['package test\n\nz := 1\n\nz := 2\n\na := 3\n\na := 4\n'];
  fails('data.test = x', 'eval_conflict_error',
    'rule data.test.a produced conflicting values:\n  3 at module-0.rego:7\n  4 at module-0.rego:9', { modules });
  fails('data.test[k] = v', 'eval_conflict_error',
    'rule data.test.a produced conflicting values:\n  3 at module-0.rego:7\n  4 at module-0.rego:9', { modules });
  fails('data.test[k] = 1', 'eval_conflict_error',
    'rule data.test.z produced conflicting values:\n  1 at module-0.rego:5\n  2 at module-0.rego:7',
    { modules: ['package test\n\na := 1\n\nz := 1\n\nz := 2\n'] });
});

test('a ground segment reads no sibling rule', () => {
  one('data.test.b = x', { modules: ['package test\n\na := 1\n\na := 2\n\nb := 3\n'], expect: '{"x":3}' });
  one('data.test.p.q.r = x', {
    modules: ['package test\n\np[k] := 1 if { k := "a" }\n\np.q.r := 1\n\np.q.z := 1\n\np.q.z := 2\n'],
    expect: '{"x":1}',
  });
  one('data.test.o.y = x', {
    modules: ['package test\n\no[k] := 1 if { k := "x" }\n\no[k] := 2 if { k := "x" }\n\no[k] := 3 if { k := "y" }\n'],
    expect: '{"x":3}',
  });
});

test('a partial object beside child documents: a package child conflicts, one rule only on a differing value', () => {
  fails('data.test.p.q = x', 'eval_conflict_error', 'object keys must be unique',
    { modules: ['package test\n\np[k] := {"r": 1} if { k := "q" }\n\np.q.r := 1\n'] });
  fails('data.test.p = x', 'eval_conflict_error', 'object keys must be unique',
    { modules: ['package test\n\np[k] := {"r": 1} if { k := "q" }\n\np.q.r := 1\n'] });
  one('data.test.p.q = x', { modules: ['package test\n\np[k] := 2 if { k := "q" }\n\np.q := 2\n'], expect: '{"x":2}' });
  fails('data.test.p.q = x', 'eval_conflict_error', 'object keys must be unique',
    { modules: ['package test\n\np[k] := 1 if { k := "q" }\n\np.q := 2\n'] });
  one('data.test.p.q = x', {
    modules: ['package test\n\np[k] := 1 if { k := "q" }\n\np.q := 2 if { false }\n'], expect: '{"x":1}',
  });
});

test('base data under a package merges into its extent, recursively', () => {
  const modules = ['package test\n\na := 1\n'];
  one('data = x', { modules, data: '{"test": {"b": 2}, "other": {"c": 3}}', expect: '{"x":{"other":{"c":3},"test":{"a":1,"b":2}}}' });
  assert.deepEqual(rows('data.test[k] = v', { modules, data: '{"test": {"b": 2}}' }),
    [{ k: 'a', v: 1 }, { k: 'b', v: 2 }]);
  assert.deepEqual(rows('data[k] = v', { modules, data: '{"base": 2}' }),
    [{ k: 'base', v: 2 }, { k: 'test', v: { a: 1 } }]);
  one('data.test.p = x', {
    modules: ['package test\n\np.q := 1\n'], data: '{"test": {"p": {"r": 2}}}', expect: '{"x":{"q":1,"r":2}}',
  });
});

test('rules reading extents, and recursion through an extent', () => {
  one('data.test.p = x', {
    modules: ['package test\n\np[k] := v if { data.other[k] = v }\n', 'package other\n\na := 1\n\nb := 2 if { false }\n'],
    expect: '{"x":{"a":1}}',
  });
  fails('data.test = x', 'rego_recursion_error', 'rule data.test.p is recursive: data.test.p -> data.test.p',
    { modules: ['package test\n\np := data.test\n'] });
});
