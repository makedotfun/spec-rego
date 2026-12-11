// L014-collections: array, object and set terms. Expected outcomes are OPA v1.23.0's, reached only through
// landed constructs: `:=` (L012), comparisons (L015) and partial set/object rules (L009/L010).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0]?.expressions.at(-1).value;

test('arrays keep source order and duplicates, objects and sets do not', () => {
  assert.equal(run('[3, 1, 3]'), '[{"expressions":[{"text":"[3, 1, 3]","value":[3,1,3]}]}]');
  assert.deepEqual(value('{3, 1, 3, 2}'), [1, 2, 3]);
  assert.deepEqual(value('{"b": 2, "a": 1}'), { a: 1, b: 2 });
  assert.deepEqual(value('[]'), []);
  assert.deepEqual(value('{}'), {});
  assert.deepEqual(value('set()'), []);
  assert.deepEqual(value('[1, 2,]'), [1, 2]);
  assert.deepEqual(value('{1, 2,}'), [1, 2]);
  assert.deepEqual(value('{"a": 1,}'), { a: 1 });
});

test('any value is a key or an element, composites included', () => {
  assert.deepEqual(value('{{1, 2}, {2, 3}}'), [[1, 2], [2, 3]]);
  assert.deepEqual(value('{[1, 2], {"a": 1}, {3}}'), [[1, 2], { a: 1 }, [3]]);
  assert.deepEqual(value('{set(), {}, []}'), [[], {}, []]);
  assert.deepEqual(value('{1: 2, {3: 4}: 5, [6]: 7, null: 8, true: 9}'),
    { 1: 2, '{"3":4}': 5, '[6]': 7, null: 8, true: 9 });
  assert.deepEqual(value('x := {[1, 2]}; x[[1.0, 2]]'), [1, 2]);
});

test('elements are evaluated: combinations, undefined and bindings', () => {
  const input = '[10, 20]';
  assert.equal(JSON.parse(run('[input[_], input[_]]', { input })).length, 4);
  assert.equal(JSON.parse(run('{input[_], 99}', { input })).length, 2);
  assert.equal(JSON.parse(run('{input[_]: 1}', { input: '["a", "b"]' })).length, 2);
  assert.equal(run('[1, input.missing]'), '[]');
  assert.equal(run('{1, input.missing}'), '[]');
  assert.equal(run('{"a": input.missing}'), '[]');
  assert.equal(run('{input.missing: 1}'), '[]');
  assert.deepEqual(value('x := 2; [x, {x: [x]}]'), [2, { 2: [2] }]);
});

test('set and object terms evaluate in term order, not source order', () => {
  // Scalars before refs and vars: the scalar 1.0 is evaluated first and stands.
  assert.equal(run('{input[0], 1.0}', { input: '[1]' }),
    '[{"expressions":[{"text":"{input[0], 1.0}","value":[1.0]}]}]');
  assert.equal(run('x := input[0]; {x, 1.0}', { input: '[1]' }).includes('"value":[1.0]'), true);
  // Refs by path: input.a (1.0) before input.b (1).
  assert.equal(run('{input.b, input.a}', { input: '{"a": 1.0, "b": 1}' }).includes('"value":[1.0]'), true);
  // An object keeps the first key spelling in term order, with the last value.
  assert.equal(run('{input[0]: "a", 1.0: "b"}', { input: '[1]' }).includes('"value":{"1.0":"a"}'), true);
});

test('duplicate keys and elements are no conflict', () => {
  assert.equal(run('{1.0: "a", 1: "b"}').includes('"value":{"1.0":"b"}'), true);
  assert.equal(run('{1: "a", 1.0: "b"}').includes('"value":{"1":"b"}'), true);
  assert.deepEqual(value('{"a": 1, "a": 2}'), { a: 2 });
  assert.deepEqual(value('{[1]: "a", [1.0]: "b"}'), { '[1]': 'b' });
  // A repeated key term is one entry: its first value term is never evaluated.
  assert.deepEqual(value('{"a": input.missing, "a": 2}'), { a: 2 });
  assert.deepEqual(value('x := "a"; {x: input.missing, x: 2}'), { a: 2 });
  assert.equal(run('{[1.0], [1]}').includes('"value":[[1.0]]'), true);
  assert.equal(run('{[1], [1.0]}').includes('"value":[[1]]'), true);
});

test('collections compare by value and index by any key', () => {
  assert.equal(value('{1, 2} == {2, 1}'), true);
  assert.equal(value('{[1]} == {[1.0]}'), true);
  assert.equal(value('[1, 2] < [1, 3]'), true);
  assert.equal(value('[] < {}'), true);
  assert.equal(value('{} < set()'), true);
  assert.deepEqual(value('[[1, 2], [3]][1]'), [3]);
  assert.equal(value('{"a": {"b": 2}}.a.b'), 2);
  assert.equal(run('{1.0}[1]').includes('"value":1}'), true);
  assert.equal(run('{"a": 1}["b"]'), '[]');
  assert.equal(JSON.parse(run('{"b": 2, "a": 1}[x]')).length, 2);
});

test('in partial rules, assign patterns and heads', () => {
  const modules = ['package t\np contains {[1, 2], {3}}\nq[{[1]: 2}] := {3, 4}'];
  assert.deepEqual(value('data.t.p', { modules }), [[[1, 2], [3]]]);
  assert.deepEqual(value('data.t.q', { modules }), { '{"[1]":2}': [3, 4] });
  assert.deepEqual(value('[a, b] := [1, 2]; [b, a]'), [2, 1]);
  assert.equal(value('{"a": x} := {"a": 5}; x'), 5);
});

test('the first element may be a comparison or membership', () => {
  assert.deepEqual(value('[1 == 1, 2]'), [true, 2]);
  assert.deepEqual(value('[1 in [1], 2]'), [true, 2]);
  assert.deepEqual(value('{1 == 1: "a"}'), { true: 'a' });
  assert.deepEqual(value('[1 < 2]'), [true]);
});

test('malformed collections are parse errors', () => {
  const bad = ['[1 2]', '[1,,2]', '[,]', '{,}', '{1:2, 3}', '{1, 2:3}', '{1:}', '{:1}', '{1;2}',
    '[x = 1]', '[x := 1]', '[1, 2', '{"a": 1', '{1, 2'];
  for (const query of bad) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});
