// L016-imports: `import data.…` and `import input.…`, with and without `as`, the no-op imports and their
// errors. Expected outcomes are OPA v1.23.0's, over the landed leaves only (complete rules, `:=`, compares).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.t.q', input = '{"x":42,"p":3}') => rego({ modules, query, input });
const value = (modules, query, input) => JSON.stringify(JSON.parse(run(modules, query, input))[0].expressions[0].value);

function error(modules, code, message) {
  assert.throws(() => run(modules), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('a data import names its last segment, an alias names the whole path', () => {
  assert.equal(value(['package a.b\np := 7', 'package t\nimport data.a.b\nq := b.p']), '7');
  assert.equal(value(['package a.b\np := 7', 'package t\nimport data.a.b as lib\nq := lib.p']), '7');
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a.p\nq := p']), '7');
  assert.equal(value(['package a\np := 7', 'package t\nimport data["a"] as z\nq := z.p']), '7');
  assert.equal(value(['package t\nimport data["a-b"]\nq := 1']), '1');
});

test('an input import reads the input document, at any depth', () => {
  assert.equal(value(['package t\nimport input.x\nq := x']), '42');
  assert.equal(value(['package t\nimport input as doc\nq := doc.x']), '42');
  assert.equal(value(['package t\nimport input.x as y\nq := y']), '42');
  assert.equal(run(['package t\nimport input.zzz\nq := zzz']), '[]');
  assert.equal(run(['package t\nimport data.zzz\nq := zzz']), '[]');
});

test('a bare import data or input, and an alias of a root name', () => {
  assert.equal(value(['package a\np := 7', 'package t\nimport data\nq := data.a.p']), '7');
  assert.equal(value(['package t\nimport input\nq := input.x']), '42');
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a as data\nq := data.p']), '7');
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a as input\nq := input.p']), '7');
  assert.equal(value(['package t\nimport input as data\nq := data.x']), '42');
});

test('keyword segments import by their last segment or an alias', () => {
  const lib = 'package foo.if.bar\nbaz := 42';
  assert.equal(value([lib, 'package t\nimport data.foo.if.bar\nq := bar.baz']), '42');
  assert.equal(value(['package foo.if\nbar := 42', 'package t\nimport data.foo.if as my_if\nq := my_if.bar']), '42');
});

test('the no-op imports compile and do nothing', () => {
  for (const imp of [
    'import rego.v1', 'import rego.v2', 'import future.keywords', 'import future.keywords.if',
    'import future.keywords.contains', 'import future.keywords.in', 'import future.keywords.every',
    'import future.keywords.not', 'import future.keywords.and', 'import future.keywords.or',
    'import rego.v1\nimport rego.v2', 'import rego.v2\nimport future.keywords.and',
  ]) {
    assert.equal(value([`package t\n${imp}\nq := 1`]), '1', imp);
  }
});

test('an import is per module, and may name its own or a circular package', () => {
  assert.equal(value(['package t\nimport data.t\np := 7\nq := t.p']), '7');
  assert.equal(value(['package a\nimport data.b\np := b.q', 'package b\nimport data.a\nq := 1'], 'data.a.p'), '1');
  assert.throws(
    () => run(['package a\np := 1', 'package t\nimport data.a\nq := a.p', 'package u\nq := a'], 'data.u.q'),
    (err) => err.code === 'rego_unsafe_var_error' && err.message === 'var a is unsafe',
  );
});

test('an import shadows a rule of its package and a builtin of its name', () => {
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a.p\np := 1\nq := p']), '7');
  assert.equal(run(['package t\nimport data.count\nq := count']), '[]');
  error(['package t\nimport data.count\nq := count(input.x)'], 'rego_type_error', 'undefined function data.count');
});

test('a declared local shadows the alias from where it stands', () => {
  const lib = 'package a\np := 7';
  assert.equal(value([lib, 'package t\nimport data.a\nq := r if { a := 1; r := a }']), '1');
  assert.equal(value([lib, 'package t\nimport data.a\nq := r if { r := a.p; a := 1 }']), '7');
  assert.equal(value([lib, 'package t\nimport data.a.p as a\nq := a if { a := a }']), '7');
  assert.equal(value([lib, 'package t\nimport data.a\nq := a if { a := 1 }']), '1');
});

test('an alias expands in a ref segment, a head segment and a comparison', () => {
  assert.equal(value(['package a\np := "p"', 'package t\nimport data.a\nq := input[a.p]']), '3');
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a\nq := a[k] if { k := "p" }']), '7');
  assert.equal(value(['package a\np := 7', 'package t\nimport data.a\nq if { a.p > 1; a.p != 8 }']), 'true');
});

test('an import must not shadow another import of the same name', () => {
  const shadow = (modules, first) => error(modules, 'rego_compile_error', `import must not shadow ${first}`);
  shadow(['package t\nimport data.a\nimport data.a\nq := 1'], 'import data.a');
  shadow(['package t\nimport data.a\nimport data.b.a\nq := 1'], 'import data.a');
  shadow(['package t\nimport data.a as x\nimport input.x\nq := 1'], 'import data.a as x');
  shadow(['package t\nimport input.x\nimport data.x\nq := 1'], 'import input.x');
  shadow(['package t\nimport data\nimport input as data\nq := 1'], 'import data');
  shadow(['package t\nimport rego.v1\nimport rego.v1\nq := 1'], 'import rego.v1');
  shadow(['package t\nimport future.keywords\nimport future.keywords\nq := 1'], 'import future.keywords');
  // The same name in another module, or in another file of the same package, is no shadow.
  assert.equal(value(['package t\nimport data.a\nq := 1', 'package t\nimport data.a\nr := 2'], 'data.t.r'), '2');
});

test('a path that is no import is a parse error', () => {
  const bad = (imp) => assert.throws(
    () => run([`package t\n${imp}\nq := 1`]),
    (err) => err.code === 'rego_parse_error',
    imp,
  );
  for (const imp of [
    'import future', 'import future.foo', 'import future.keywords.foo', 'import future.keywords.if.extra',
    'import rego', 'import rego.v3', 'import rego.v1 as x', 'import future.keywords.if as x',
    'import data.a[1]', 'import data.a[x]', 'import input[true]',
  ]) bad(imp);
});
