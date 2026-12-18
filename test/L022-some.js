// L022-some: `some x, y` declared locals and their scope. Expected outcomes
// are OPA v1.23.0's; rows are compared as a set of bindings. The first three
// tests are examples/L022-some.json ex1-ex3; the rest probe the parser entry
// (the `some … in` handover, patterns, parse errors) and scope (shadowing in
// a comprehension, declaration errors), which is where this leaf can go
// wrong over the landed locals/declarations/safety stages.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (arg) => JSON.parse(rego(arg)).map((row) => JSON.stringify(row.bindings ?? {})).sort();
const check = (arg, expected) => assert.deepEqual(bindings(arg), expected.map((row) => JSON.stringify(row)).sort());
const fails = (arg, code, message) => assert.throws(
  () => rego(arg),
  (err) => err.code === code && (message === undefined || err.message.includes(message)),
);

test('ex1: a declared local that cannot unify leaves the rule undefined', () => {
  check({
    modules: ['package test\n\np if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'],
    query: 'data.test.p = x',
    input: '{"foos":["foo"]}',
  }, []);
});

test('ex2: a declared local binds by iteration', () => {
  check({
    modules: ['package test\n\np := foo if {\n\tsome foo\n\tfoo == input.foos[foo]\n}\n'],
    query: 'data.test.p = x',
    input: '{"foos":[2,1,0]}',
  }, [{ x: 1 }]);
});

test('several variables in one declaration', () => {
  check({
    modules: ['package test\n\np := [x, y, z] if {\n\tsome x, y, z\n\tx = 1\n\ty = 2\n\tz = 3\n}\n'],
    query: 'data.test.p = v',
  }, [{ v: [1, 2, 3] }]);
});

test('a declaration in the query binds and is shown', () => {
  check({ query: 'some x; x = input[_]' , input: '[10, 20]' }, [{ x: 10 }, { x: 20 }]);
});

test('the some-in handover keeps patterns (L024)', () => {
  check({
    modules: ['package test\n\np := x if {\n\tsome {"foo": x} in input\n}\n'],
    query: 'data.test.p = v',
    input: '[{"foo": 7}]',
  }, [{ v: 7 }]);
  check({
    modules: ['package test\n\np := x if {\n\tsome "foo", x in input\n}\n'],
    query: 'data.test.p = v',
    input: '{"foo": 7, "bar": 8}',
  }, [{ v: 7 }]);
});

test('a declared local shadows an outer variable in a comprehension', () => {
  check({
    modules: ['package test\n\np := y if {\n\tx := 1\n\ty := [x | some x; x = 2]\n}\n'],
    query: 'data.test.p = v',
  }, [{ v: [2] }]);
});

test('a declared local shadows a rule of the same package', () => {
  check({
    modules: ['package test\n\nq := 1\n\np := q if {\n\tsome q\n\tq = 2\n}\n'],
    query: 'data.test.p = v',
  }, [{ v: 2 }]);
});

test('declaring a name twice is a compile error', () => {
  fails({
    modules: ['package test\n\np if {\n\tsome x\n\tsome x\n\tx = 1\n}\n'],
    query: 'data.test.p = v',
  }, 'rego_compile_error', 'var x declared above');
});

test('an unused declared variable is a compile error', () => {
  fails({
    modules: ['package test\n\np if {\n\tsome x\n\ttrue\n}\n'],
    query: 'data.test.p = v',
  }, 'rego_compile_error', 'declared var x unused');
});

test('a non-variable declaration is a parse error', () => {
  fails({ modules: ['package test\n\np if {\n\tsome 1\n}\n'], query: 'data.test.p = v' }, 'rego_parse_error');
  fails({ modules: ['package test\n\np if {\n\tsome x, y, z in input\n}\n'], query: 'data.test.p = v' }, 'rego_parse_error');
});
