// L020-base-virtual: base data and rules under one path, merged. Expected outcomes are OPA
// v1.23.0's; a row is written as [its expressions' values, its bindings], an error as its code
// and message.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hookOf } from '../src/core/registry.js';
import { parseJSON } from '../src/core/json.js';
import { rego } from '../src/index.js';

const rowsOf = (arg) => JSON.parse(rego(arg)).map((row) => [row.expressions.map((e) => e.value), row.bindings ?? {}]);
const failure = (err) => `${err.code}: ${err.message}`;
const check = (arg, expected) => assert.equal(JSON.stringify(rowsOf(arg)), expected);

test('base keys and rule keys stand together in one package', () => {
  check({ modules: ['package a\np := 1'], query: 'data.a = x', data: '{"a":{"q":2}}' }, '[[[true],{"x":{"p":1,"q":2}}]]');
});

test('the merge is recursive: a nested package over a nested base document', () => {
  check(
    { modules: ['package a.b.c\np := 1'], query: 'data = x', data: '{"a":{"b":{"c":{"q":2},"d":3},"e":4},"z":5}' },
    '[[[true],{"x":{"a":{"b":{"c":{"p":1,"q":2},"d":3},"e":4},"z":5}}]]',
  );
});

test('two packages sharing one base node each merge their own branch', () => {
  check(
    { modules: ['package a.b\np := 1', 'package a.c\nq := 2'], query: 'data.a = x', data: '{"a":{"b":{"u":1},"c":{"v":2},"w":3}}' },
    '[[[true],{"x":{"b":{"p":1,"u":1},"c":{"q":2,"v":2},"w":3}}]]',
  );
});

test('a ground ref reads a base key and a rule key alike', () => {
  check({ modules: ['package a\np := 1'], query: 'data.a.q = x', data: '{"a":{"q":2}}' }, '[[[true],{"x":2}]]');
  check({ modules: ['package a\np := 1'], query: 'data.a.p = x', data: '{"a":{"q":2}}' }, '[[[true],{"x":1}]]');
});

test('a variable ranges over base and virtual keys alike', () => {
  check(
    { modules: ['package a\np := 1'], query: 'data.a[k] = v', data: '{"a":{"q":2}}' },
    '[[[true],{"k":"p","v":1}],[[true],{"k":"q","v":2}]]',
  );
});

test('a variable at the root ranges over packages and base keys, merged where they meet', () => {
  check(
    { modules: ['package a\np := 1'], query: 'data[k] = v', data: '{"a":{"q":2},"z":3}' },
    '[[[true],{"k":"a","v":{"p":1,"q":2}}],[[true],{"k":"z","v":3}]]',
  );
});

test('a variable over nested packages with no base document', () => {
  check(
    { modules: ['package a.b\np := 1', 'package a.c\nq := 2'], query: 'data.a[k] = v', data: '{}' },
    '[[[true],{"k":"b","v":{"p":1}}],[[true],{"k":"c","v":{"q":2}}]]',
  );
});

test('the ref walks on from a variable key into both branches', () => {
  check(
    { modules: ['package a\np := {"n": 1}'], query: 'data.a[k].n = v', data: '{"a":{"q":{"n":2}}}' },
    '[[[true],{"k":"p","v":1}],[[true],{"k":"q","v":2}]]',
  );
});

test('an undefined rule leaves its base siblings standing, deep down too', () => {
  check(
    { modules: ['package a.b\np := 1 if { false }'], query: 'data.a = x', data: '{"a":{"b":{"q":2}}}' },
    '[[[true],{"x":{"b":{"q":2}}}]]',
  );
});

test('a partial set and a partial object merge over base siblings', () => {
  check(
    { modules: ['package a.b\np contains 1'], query: 'data.a = x', data: '{"a":{"b":{"q":2}}}' },
    '[[[true],{"x":{"b":{"p":[1],"q":2}}}]]',
  );
  check(
    { modules: ['package a.b\np[k] := 1 if { k := "x" }'], query: 'data.a = x', data: '{"a":{"b":{"q":2}}}' },
    '[[[true],{"x":{"b":{"p":{"x":1},"q":2}}}]]',
  );
});

test('an empty partial set is a key of the merged document', () => {
  check(
    { modules: ['package a\np contains x if { false; x := 1 }'], query: 'data.a[k] = v', data: '{"a":{"q":2}}' },
    '[[[true],{"k":"p","v":[]}],[[true],{"k":"q","v":2}]]',
  );
});

test('a default and an else value merge over base siblings', () => {
  check(
    { modules: ['package a\ndefault p := 1\np := 2 if { false }'], query: 'data.a = x', data: '{"a":{"q":3}}' },
    '[[[true],{"x":{"p":1,"q":3}}]]',
  );
  check(
    { modules: ['package a.b\np := 1 if { false } else := 2'], query: 'data.a = x', data: '{"a":{"b":{"q":3}}}' },
    '[[[true],{"x":{"b":{"p":2,"q":3}}}]]',
  );
});

test('an empty package over a base document leaves the base document standing', () => {
  check({ modules: ['package a.b'], query: 'data.a.b = x', data: '{"a":{"b":{"q":2}}}' }, '[[[true],{"x":{"q":2}}]]');
  check({ modules: ['package a.b'], query: 'data.a.b = x', data: '{"a":{"b":5}}' }, '[[[true],{"x":5}]]');
  check({ modules: ['package a.b'], query: 'data.a = x', data: '{"a":{"c":3}}' }, '[[[true],{"x":{"b":{},"c":3}}]]');
});

test('a function is no document: its package merges as if it were empty', () => {
  check(
    { modules: ['package a\nf(x) := x'], query: 'data.a = x', data: '{"a":{"q":2}}' },
    '[[[true],{"x":{"q":2}}]]',
  );
  check(
    { modules: ['package a\nf(x) := x'], query: 'data.a[k] = v', data: '{"a":{"f":5,"q":2}}' },
    '[[[true],{"k":"f","v":5}],[[true],{"k":"q","v":2}]]',
  );
});

test('dynamic dispatch into a merged package, base key and rule key', () => {
  check({ modules: ['package a\np := 1'], query: 'k := "q"; data.a[k] = x', data: '{"a":{"q":2}}' }, '[[[true,true],{"k":"q","x":2}]]');
  check({ modules: ['package a\np := 1'], query: 'k := "p"; data.a[k] = x', data: '{"a":{"q":2}}' }, '[[[true,true],{"k":"p","x":1}]]');
});

test('a base array under a package gives way to the extent', () => {
  check(
    { modules: ['package a.b\np := 1'], query: 'data.a = x', data: '{"a":[10,20]}' },
    '[[[true],{"x":{"b":{"p":1}}}]]',
  );
  check(
    { modules: ['package a.b\np := 1'], query: 'data.a[k] = v', data: '{"a":[10,20]}' },
    '[[[true],{"k":"b","v":{"p":1}}]]',
  );
});

test('a rule whose path holds a base value is the compile conflict', () => {
  assert.throws(
    () => rego({ modules: ['package a\np := 1'], query: 'data.a = x', data: '{"a":{"p":9}}' }),
    (err) => err.name === 'RegoError' && failure(err) === 'rego_compile_error: conflicting rule for data path a/p found',
  );
  assert.throws(
    () => rego({ modules: ['package a\np := 1'], query: 'data.a = x', data: '{"a":5}' }),
    (err) => err.name === 'RegoError' && failure(err) === 'rego_compile_error: conflicting rule for data path a/p found',
  );
});

test('a conflicting rule inside a merged extent raises, whole and by variable alike', () => {
  const arg = { modules: ['package a\nz := 1\nz := 2'], data: '{"a":{"q":2}}' };
  for (const query of ['data.a = x', 'data.a[k] = v']) {
    assert.throws(
      () => rego({ ...arg, query }),
      (err) => err.name === 'RegoError'
        && failure(err) === 'eval_conflict_error: rule data.a.z produced conflicting values:\n  1 at module-0.rego:2\n  2 at module-0.rego:3',
    );
  }
});

test('an object rule key conflict inside a merged extent raises', () => {
  assert.throws(
    () => rego({
      modules: ['package a\np[x] := 1 if { x := "m" }\np[x] := 2 if { x := "m" }'],
      query: 'data.a = x',
      data: '{"a":{"s":3}}',
    }),
    (err) => err.name === 'RegoError' && failure(err) === 'eval_conflict_error: object keys must be unique',
  );
});

test('a rule reading a merged document sees the whole merge', () => {
  check(
    { modules: ['package a.b\np := 1', 'package x\nr := data.a'], query: 'data.x.r = v', data: '{"a":{"b":{"q":2},"c":3}}' },
    '[[[true],{"v":{"b":{"p":1,"q":2},"c":3}}]]',
  );
});

test('the merge hook leaves a base document under an empty extent as it is', () => {
  const node = { key: 'b', path: ['a', 'b'], children: new Map(), rules: null };
  const base = parseJSON('{"q":2}');
  assert.equal(hookOf('merge')(base, node, {}), base);
});
