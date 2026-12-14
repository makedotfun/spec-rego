// L028-object-compr: object comprehensions `{k: v | body}` and their key conflict
// (DESIGN.md "The AST", "Evaluation"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"users":[{"name":"alice","team":"red"},{"name":"bob","team":"blue"}],'
  + '"scores":{"a":1,"b":2},"xs":[10,20,30]}';
const run = (query, modules = []) => rego({ modules, query, input });
const bindings = (query, modules) => JSON.parse(run(query, modules)).map((row) => row.bindings ?? {});

test('entries from the body answers', () => {
  assert.deepEqual(bindings('x := {k: v | v := input.scores[k]}'), [{ x: { a: 1, b: 2 } }]);
  assert.deepEqual(bindings('x := {u.name: u.team | u := input.users[_]}'),
    [{ x: { alice: 'red', bob: 'blue' } }]);
  assert.deepEqual(bindings('x := {i: v | v := input.xs[i]}'), [{ x: { 0: 10, 1: 20, 2: 30 } }]);
  assert.deepEqual(bindings('x := {"only": 1 | true}'), [{ x: { only: 1 } }]);
});

test('a body with no answer is the empty object, defined', () => {
  assert.deepEqual(bindings('x := {k: 1 | k := input.missing[_]}'), [{ x: {} }]);
  assert.deepEqual(bindings('x := {k: v | v := input.scores[k]; v > 5}'), [{ x: {} }]);
  assert.deepEqual(bindings('x := {k: input.absent | k := "a"}'), [{ x: {} }]);
});

test('captured variables are read; inner bindings stay inside', () => {
  assert.deepEqual(bindings('team := "red"; x := {u.name: team | u := input.users[_]; u.team == team}'),
    [{ team: 'red', x: { alice: 'red' } }]);
  assert.deepEqual(bindings('x := {k: v | v := input.scores[k]}; k = "a"'), [{ k: 'a', x: { a: 1, b: 2 } }]);
  assert.deepEqual(bindings('y := 7; x := {k: y | k := "a"}; y = 7'), [{ x: { a: 7 }, y: 7 }]);
});

test('the key conflict', () => {
  const conflict = (query) => assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_conflict_error', 'object keys must be unique']);
    return true;
  });
  conflict('x := {"a": u.name | u := input.users[_]}');
  conflict('x := {"a": v | v := input.xs[_]}');
  // The same key with the same value, however often, is one entry.
  assert.deepEqual(bindings('x := {u.team: 1 | u := input.users[_]}'), [{ x: { blue: 1, red: 1 } }]);
  assert.deepEqual(bindings('x := {k: 1 | k := 1.0}'), [{ x: { '1.0': 1 } }]);
});

test('keys of any type, nested comprehensions, in rules', () => {
  assert.deepEqual(bindings('x := {[1, 2]: "pair" | true}'), [{ x: { '[1,2]': 'pair' } }]);
  assert.deepEqual(bindings('x := {k: {j: w | w := input.scores[j]} | k := "all"}'),
    [{ x: { all: { a: 1, b: 2 } } }]);
  const modules = ['package test\n\nby_team := {t: {u.name: true | u := input.users[_]; u.team == t} | t := input.users[_].team}\n'];
  assert.deepEqual(bindings('data.test.by_team = x', modules),
    [{ x: { blue: { bob: true }, red: { alice: true } } }]);
});

test('unification against a comprehension', () => {
  assert.deepEqual(bindings('{k: v | v := input.scores[k]} = {"a": 1, "b": 2}'), [{}]);
  assert.deepEqual(bindings('{k: v | v := input.scores[k]} = {"a": 1}'), []);
  assert.deepEqual(bindings('x = {k: v | v := input.scores[k]}; x.a = n'), [{ n: 1, x: { a: 1, b: 2 } }]);
});

test('an empty body is a parse error', () => {
  assert.throws(() => run('x := {"a": 1 | }'), (err) => err.code === 'rego_parse_error');
});
