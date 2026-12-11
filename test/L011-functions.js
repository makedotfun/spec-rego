// L011-functions: functions, several definitions, argument patterns, the output argument,
// the conflict error. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const rows = (modules, query, extra) => JSON.parse(run(modules, query, extra));
const value = (modules, query, extra) => rows(modules, query, extra)[0]?.expressions[0].value;
const bindings = (modules, query, extra) => rows(modules, query, extra).map((row) => row.bindings ?? {});

test('every definition is tried, and the one that answers wins', () => {
  const mod = ['package test\nf(x) := 1 if { x == 2 }\nf(x) := 2 if { x == 3 }'];
  assert.equal(value(mod, 'data.test.f(2)'), 1);
  assert.equal(value(mod, 'data.test.f(3)'), 2);
  assert.deepEqual(rows(mod, 'data.test.f(4)'), []);
  const two = ['package test\nf(x) := 1 if { x == 2 }', 'package test\nf(x) := 2 if { x == 3 }'];
  assert.equal(value(two, 'data.test.f(3)'), 2);
});

test('definitions that disagree are the conflict error', () => {
  const mod = ['package test\nf(x) := 1 if { x == 2 }\nf(x) := 2 if { x == 2 }'];
  assert.throws(() => run(mod, 'data.test.f(2)'), (err) => {
    assert.deepEqual([err.name, err.code, err.message], [
      'RegoError',
      'eval_conflict_error',
      'function data.test.f produced conflicting values for the same inputs:\n'
        + '  1 at module-0.rego:2\n  2 at module-0.rego:3',
    ]);
    return true;
  });
  const agree = ['package test\nf(x) := 1\nf(x) := 1'];
  assert.equal(value(agree, 'data.test.f(9)'), 1);
});

test('arguments are matched as patterns', () => {
  assert.equal(value(['package test\nf([a, b]) := a + b'], 'data.test.f([3, 4])'), 7);
  assert.equal(value(['package test\nf({"a": v}) := v'], 'data.test.f({"a": 5})'), 5);
  assert.equal(value(['package test\nf({"a": x, "a": y}) := y'], 'data.test.f({"a": 5})'), 5);
  assert.equal(value(['package test\nf(1) := "one"\nf(2) := "two"'], 'data.test.f(2)'), 'two');
  assert.equal(value(['package test\nf(_) := 7'], 'data.test.f(1)'), 7);
  assert.equal(value(['package test\nf(x, x) := x'], 'data.test.f(3, 3)'), 3);
  assert.deepEqual(rows(['package test\nf(x, x) := x'], 'data.test.f(3, 4)'), []);
  assert.equal(value(['package test\nf([{"a": v}, [w]]) := v + w'], 'data.test.f([{"a": 1}, [2]])'), 3);
});

test('a bare head gives true, an = head gives its value', () => {
  assert.equal(value(['package test\nf(x) if { x > 1 }'], 'data.test.f(2)'), true);
  assert.deepEqual(rows(['package test\nf(x) if { x > 1 }'], 'data.test.f(0)'), []);
  assert.equal(value(['package test\nf(x) = x + 1'], 'data.test.f(2)'), 3);
});

test('the output argument is matched against the result', () => {
  const mod = ['package test\nf(x) := x + 1'];
  assert.deepEqual(bindings(mod, 'data.test.f(2, y)'), [{ y: 3 }]);
  assert.deepEqual(bindings(mod, 'data.test.f(2, 3)'), [{}]);
  assert.deepEqual(bindings(mod, 'data.test.f(2, 4)'), []);
  const pair = ['package test\nf(x) := [x, x]'];
  assert.deepEqual(bindings(pair, 'data.test.f(2, [a, b])'), [{ a: 2, b: 2 }]);
});

test('a value the output cannot take counts as not given', () => {
  const conflict = ['package test\nf(x) := 1\nf(x) := 2'];
  assert.deepEqual(bindings(conflict, 'data.test.f(1, 1)'), [{}]);
  assert.throws(() => run(conflict, 'data.test.f(1, y)'), /eval_conflict_error|produced conflicting/);
  const defaulted = ['package test\ndefault f(x) := 7\nf(x) := 1'];
  assert.deepEqual(bindings(defaulted, 'data.test.f(1, 7)'), [{}]);
});

test('the default answers when no definition does', () => {
  const mod = ['package test\ndefault f(x) := 7\nf(x) := 1 if { x == 2 }\nf(x) := 2 if { x == 3 }'];
  assert.equal(value(mod, 'data.test.f(3)'), 2);
  assert.equal(value(mod, 'data.test.f(9)'), 7);
  assert.deepEqual(bindings(mod, 'data.test.f(9, y)'), [{ y: 7 }]);
});

test('a builtin error in a definition leaves the others to answer', () => {
  const mod = ['package test\nf(x) := 1 if { y := 1/0 }\nf(x) := 2'];
  assert.equal(value(mod, 'data.test.f(1)'), 2);
  assert.throws(() => run(mod, 'data.test.f(1)', { strict: true }), (err) => {
    assert.deepEqual([err.code, err.message], ['eval_builtin_error', 'div: divide by zero']);
    return true;
  });
});

test('argument terms bind variables, and functions call functions', () => {
  const mod = ['package test\nf(x) := x * 2'];
  const extra = { input: '{"a":[10,20]}' };
  assert.deepEqual(bindings(mod, 'data.test.f(input.a[i], y)', extra), [{ i: 0, y: 20 }, { i: 1, y: 40 }]);
  const nested = ['package test\ng(x) := x + 1\nf(x) := g(x) * 2'];
  assert.equal(value(nested, 'data.test.f(3)'), 8);
});
