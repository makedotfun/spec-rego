// L019-virtual-docs: Virtual documents (DESIGN.md "Rules and documents"). A ref that stops above rules, a
// variable in a ref over the rule tree, and the package extent merged over the base document.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('a ref that stops above rules reads the package as an object', () => {
  const modules = ['package test\n\ndefault a := 1\n\nb := 2\n'];
  assert.equal(run(modules, 'data.test = x'), bound('data.test = x', '{"a":1,"b":2}'));
  const fns = ['package test\n\np := 1\n\nf(x) := x\n'];
  assert.equal(run(fns, 'data.test = x'), bound('data.test = x', '{"p":1}'));
  // A function read as a value is a compile error, in OPA as here.
  assert.throws(
    () => run(fns, 'data.test.f = x'),
    (err) => err.code === 'rego_type_error'
      && err.message === 'function data.test.f used as reference, not called',
  );
  const undef = ['package test\n\np := 1 if false\n\nq := 2\n'];
  assert.equal(run(undef, 'data.test = x'), bound('data.test = x', '{"q":2}'));
  const empty = ['package test\n'];
  assert.equal(run(empty, 'data.test = x'), bound('data.test = x', '{}'));
});

test('a variable in a ref iterates the rule tree, package by package', () => {
  const nested = ['package a.b\np := 1\n', 'package a.c\nq := 2\n'];
  assert.equal(
    run(nested, 'data.a[x] = y'),
    '[{"bindings":{"x":"b","y":{"p":1}},"expressions":[{"text":"data.a[x] = y","value":true}]},'
    + '{"bindings":{"x":"c","y":{"q":2}},"expressions":[{"text":"data.a[x] = y","value":true}]}]',
  );
  const mixed = ['package test\np := 1\n', 'package test.r\ns := 2\n'];
  assert.equal(
    run(mixed, 'data.test[x] = y'),
    '[{"bindings":{"x":"p","y":1},"expressions":[{"text":"data.test[x] = y","value":true}]},'
    + '{"bindings":{"x":"r","y":{"s":2}},"expressions":[{"text":"data.test[x] = y","value":true}]}]',
  );
  const deep = ['package a.b.c\nd := 5\n'];
  assert.equal(
    run(deep, 'data.a[x][y] = z'),
    '[{"bindings":{"x":"b","y":"c","z":{"d":5}},"expressions":[{"text":"data.a[x][y] = z","value":true}]}]',
  );
  const root = ['package a.b\np := 1\n', 'package c\nq := 2\n'];
  assert.equal(
    run(root, 'data[x] = y'),
    '[{"bindings":{"x":"a","y":{"b":{"p":1}}},"expressions":[{"text":"data[x] = y","value":true}]},'
    + '{"bindings":{"x":"c","y":{"q":2}},"expressions":[{"text":"data[x] = y","value":true}]}]',
  );
  const emptyPkg = ['package a.b\np := 1 if false\n'];
  assert.equal(
    run(emptyPkg, 'data.a[x] = y'),
    '[{"bindings":{"x":"b","y":{}},"expressions":[{"text":"data.a[x] = y","value":true}]}]',
  );
});

test('a conflict inside an extent is raised, not skipped', () => {
  const clash = ['package test\np := 1\np := 2\n'];
  assert.throws(
    () => run(clash, 'data.test = x'),
    (err) => err.code === 'eval_conflict_error'
      && err.message.startsWith('rule data.test.p produced conflicting values:'),
  );
  assert.throws(
    () => run(clash, 'data.test[x] = y'),
    (err) => err.code === 'eval_conflict_error',
  );
});

test('the extent merges over the base document, key by key', () => {
  const flat = ['package test\np := 2\n'];
  assert.equal(
    run(flat, 'data.test = x', { data: '{"test": {"base": 1}}' }),
    bound('data.test = x', '{"base":1,"p":2}'),
  );
  const nested = ['package a.b\np := 1\n'];
  assert.equal(
    run(nested, 'data.a = x', { data: '{"a": {"b": {"base": 7}}}' }),
    bound('data.a = x', '{"b":{"base":7,"p":1}}'),
  );
  assert.equal(
    run(nested, 'data.a[x] = y', { data: '{"a": {"b": {"base": 7}}}' }),
    '[{"bindings":{"x":"b","y":{"base":7,"p":1}},"expressions":[{"text":"data.a[x] = y","value":true}]}]',
  );
  const overridden = ['package test\np := 2\n'];
  // A rule over a base value at its own path is a compile error, in OPA as here: the merge below
  // only ever meets base keys no rule claims.
  assert.throws(
    () => run(overridden, 'data.test = x', { data: '{"test": {"p": 99, "q": 3}}' }),
    (err) => err.code === 'rego_compile_error'
      && err.message === 'conflicting rule for data path test/p found',
  );
  const undefRule = ['package test\np := 1 if false\n'];
  assert.throws(
    () => run(undefRule, 'data.test = x', { data: '{"test": {"p": 99}}' }),
    (err) => err.code === 'rego_compile_error'
      && err.message === 'conflicting rule for data path test/p found',
  );
  const emptyPkg = ['package test\n'];
  assert.equal(run(emptyPkg, 'data.test = x', { data: '{"test": 5}' }), bound('data.test = x', '5'));
});

test('partial rules read as values through the extent', () => {
  const set = ['package test\np contains 1 if true\np contains 2 if true\n'];
  assert.equal(run(set, 'data.test = x'), bound('data.test = x', '{"p":[1,2]}'));
  const obj = ['package test\np["a"] := 1 if true\np["b"] := 2 if true\n'];
  assert.equal(run(obj, 'data.test.p[x] = y'), '[{"bindings":{"x":"a","y":1},'
    + '"expressions":[{"text":"data.test.p[x] = y","value":true}]},'
    + '{"bindings":{"x":"b","y":2},"expressions":[{"text":"data.test.p[x] = y","value":true}]}]');
});

test('dynamic dispatch: a ref with variables over the rule tree', () => {
  const modules = ['package test\n\np := a[b].c if b := "b"\n\na.b.c := "C"\n\na.x.d := "D"\n'];
  assert.equal(run(modules, 'data.test.p = x'), bound('data.test.p = x', '"C"'));
  const cross = [
    'package test\np := data[first].allow.see.something_else if first := "primary"\n',
    'package primary\nallow.see.something_else if true\n',
  ];
  assert.equal(run(cross, 'data.test.p = x'), bound('data.test.p = x', 'true'));
});

test('a `with` replacement shadows the virtual rules at and under its path', () => {
  const obj = ['package generated\n\nq["a"] := 1\n\nq["b"] := 2\n\np[x] := y if {\n\tdata.generated.q[x] = y with data.generated.q as {"a": 3, "c": 4}\n}\n'];
  assert.equal(run(obj, 'data.generated.p = x'), bound('data.generated.p = x', '{"a":3,"c":4}'));
  const plain = ['package generated\n\nq["a"] := 1\n\nq["b"] := 2\n'];
  assert.equal(
    run(plain, 'x := data.generated.q[y] with data.generated.q as {"a": 3, "c": 4}'),
    '[{"bindings":{"x":3,"y":"a"},"expressions":[{"text":"x := data.generated.q[y] with data.generated.q as {\\"a\\": 3, \\"c\\": 4}","value":true}]},'
    + '{"bindings":{"x":4,"y":"c"},"expressions":[{"text":"x := data.generated.q[y] with data.generated.q as {\\"a\\": 3, \\"c\\": 4}","value":true}]}]',
  );
  assert.equal(
    run(plain, 'data.generated.q = z with data.generated.q as {"a": 3, "c": 4}'),
    '[{"bindings":{"z":{"a":3,"c":4}},"expressions":[{"text":"data.generated.q = z with data.generated.q as {\\"a\\": 3, \\"c\\": 4}","value":true}]}]',
  );
  assert.equal(
    run(plain, 'data.generated.q["a"] = v with data.generated.q as {"a": 3, "c": 4}'),
    '[{"bindings":{"v":3},"expressions":[{"text":"data.generated.q[\\"a\\"] = v with data.generated.q as {\\"a\\": 3, \\"c\\": 4}","value":true}]}]',
  );
});
