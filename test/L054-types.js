// L054-types: is_array, is_boolean, is_null, is_number, is_object, is_set, is_string, type_name
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: every operand type is accepted, each is_*
// answers a boolean and never errors, and type_name answers "null", "boolean", "number", "string",
// "array", "object" or "set".

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The value of `p := <expr>`, as the list of x bindings of data.test.p = x ([] when p is undefined).
const run = (expr, { input, strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};

// One representative of each of the seven types, with the is_* that holds of it and its type_name.
const VALUES = [
  ['null', 'is_null', 'null'],
  ['true', 'is_boolean', 'boolean'],
  ['false', 'is_boolean', 'boolean'],
  ['0', 'is_number', 'number'],
  ['-42.0', 'is_number', 'number'],
  ['1e100', 'is_number', 'number'],
  ['"Hello"', 'is_string', 'string'],
  ['""', 'is_string', 'string'],
  ['[1, 2, 3]', 'is_array', 'array'],
  ['[]', 'is_array', 'array'],
  ['{"a": 1}', 'is_object', 'object'],
  ['{}', 'is_object', 'object'],
  ['{1, 2, 3}', 'is_set', 'set'],
  ['set()', 'is_set', 'set'],
];
const PREDICATES = ['is_array', 'is_boolean', 'is_null', 'is_number', 'is_object', 'is_set', 'is_string'];

test('each is_* holds of exactly its own type, and type_name names that type', () => {
  for (const [value, holds, name] of VALUES) {
    for (const pred of PREDICATES) {
      assert.deepEqual(run(`${pred}(${value})`), [pred === holds], `${pred}(${value})`);
    }
    assert.deepEqual(run(`type_name(${value})`), [name], `type_name(${value})`);
  }
});

test('composite values are of their outer type, whatever they hold', () => {
  assert.deepEqual(run('is_array([{"a": {1, 2}}, null])'), [true]);
  assert.deepEqual(run('is_object({[1, 2]: "x", {3}: [true]})'), [true]);
  assert.deepEqual(run('is_set({{1}, {"a": 1}, [1]})'), [true]);
  assert.deepEqual(run('type_name({{"a": 1}})'), ['set']);
  assert.deepEqual(run('is_array({1, 2, 3})'), [false]);
  assert.deepEqual(run('is_set([1, 2, 3])'), [false]);
  assert.deepEqual(run('is_object({1, 2, 3})'), [false]);
  assert.deepEqual(run('is_set({"a": 1})'), [false]);
});

test('a false answer does not hold as a body expression, but binds through the output argument', () => {
  const modules = ['package test\np if { is_string(1) }\nq := x if { is_string(1, x) }\nr := x if { type_name([1], x) }'];
  const ask = (query) => JSON.parse(rego({ modules, query })).map((row) => row.bindings.x);
  assert.deepEqual(ask('data.test.p = x'), []);
  assert.deepEqual(ask('data.test.q = x'), [false]);
  assert.deepEqual(ask('data.test.r = x'), ['array']);
});

test('filtering a mixed array by type', () => {
  const modules = ['package test\np contains x if { x := [true, 1, "Hey", null, [1], {1}, {"a": 1}][_]; is_number(x) }'
    + '\nq contains x if { x := [true, 1, "Hey"][_]; is_string(x) }'
    + '\nr contains x if { x := [false, 1, "Hey"][_]; is_boolean(x) }'];
  const ask = (query) => JSON.parse(rego({ modules, query })).map((row) => row.bindings.x);
  assert.deepEqual(ask('data.test.p = x'), [[1]]);
  assert.deepEqual(ask('data.test.q = x'), [['Hey']]);
  assert.deepEqual(ask('data.test.r = x'), [[false]]);
});

test('no value errors, strict or not; an undefined operand leaves the call undefined', () => {
  for (const [value] of VALUES) {
    for (const pred of PREDICATES) assert.deepEqual(run(`${pred}(${value})`, { strict: true }), run(`${pred}(${value})`));
    assert.equal(run(`type_name(${value})`, { strict: true }).length, 1);
  }
  assert.deepEqual(run('is_number(input.missing)', { input: '{}', strict: true }), []);
  const modules = ['package test\np := x if { is_number(input.missing, x) }\nq := x if { type_name(input.missing, x) }'];
  const ask = (query) => JSON.parse(rego({ modules, query, input: '{}', strict: true })).map((row) => row.bindings.x);
  assert.deepEqual(ask('data.test.p = x'), []);
  assert.deepEqual(ask('data.test.q = x'), []);
});

test('values arriving through input keep their type', () => {
  const input = '{"n": 1.5, "s": "x", "a": [1], "o": {"k": true}, "z": null, "b": false}';
  assert.deepEqual(run('[type_name(input.n), type_name(input.s), type_name(input.a),'
    + ' type_name(input.o), type_name(input.z), type_name(input.b)]', { input }),
  [['number', 'string', 'array', 'object', 'null', 'boolean']]);
  assert.deepEqual(run('[is_number(input.n), is_string(input.n), is_array(input.a), is_set(input.a),'
    + ' is_object(input.o), is_null(input.z), is_boolean(input.b)]', { input }),
  [[true, false, true, false, true, true, true]]);
});
