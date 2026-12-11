// L014-collections: array, object and set terms, any value as a key, their elements evaluated in term order.
// Expected outcomes are OPA v1.23.0's; comprehensions, set union and unification patterns are other leaves'.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[10,20],"x":1.0}';
const run = (query, extra = {}) => rego({ query, input, data: '{"d":[1.0,2]}', ...extra });
const value = (query, extra) => JSON.parse(run(query, extra))[0]?.expressions[0].value;

test('ground collections, nested and empty', () => {
  assert.deepEqual(value('[1, "a", true, null]'), [1, 'a', true, null]);
  assert.deepEqual(value('[]'), []);
  assert.deepEqual(value('{}'), {});
  assert.deepEqual(value('set()'), []);
  assert.deepEqual(value('{{1,2},{3}}'), [[1, 2], [3]]);
  assert.deepEqual(value('{"a": [1, {2,3}], "b": {"c": []}}'), { a: [1, [2, 3]], b: { c: [] } });
  assert.deepEqual(value('{[1,2]: "a", {3:4}: "b", {5}: "c"}'), { '[1,2]': 'a', '{"3":4}': 'b', '[5]': 'c' });
  assert.equal(run('[1,2,]'), '[{"expressions":[{"text":"[1,2,]","value":[1,2]}]}]');
  assert.deepEqual(value('{1,2,}'), [1, 2]);
  assert.deepEqual(value('{"a":1,}'), { a: 1 });
});

test('equal elements and keys: the first spelling stands, the last value', () => {
  assert.equal(run('{1.0: "a", 1: "b"}'),
    '[{"expressions":[{"text":"{1.0: \\"a\\", 1: \\"b\\"}","value":{"1.0":"b"}}]}]');
  assert.equal(run('{1: "b", 1.0: "a"}'),
    '[{"expressions":[{"text":"{1: \\"b\\", 1.0: \\"a\\"}","value":{"1":"a"}}]}]');
  assert.deepEqual(value('{1.0, 1}'), [1.0]);
  assert.ok(run('{1.0, 1}').includes('"value":[1.0]'));
  assert.ok(run('{1, 1.0}').includes('"value":[1]'));
  assert.ok(run('{[1.0]: "a", [1]: "b"}').includes('"value":{"[1.0]":"b"}'));
  // A scalar sorts before a ref, so the scalar's spelling stands whichever way they are written.
  assert.ok(run('{input.x, 1}').includes('"value":[1]'));
  assert.ok(run('{input.x: "a", 1: "b"}').includes('"value":{"1":"a"}'));
  assert.ok(run('y := 1.0; x := {y: "a", 1: "b"}').includes('"x":{"1":"a"}'));
});

test('a term-equal duplicate is one element already when read', () => {
  assert.deepEqual(value('{1: input.missing, 1: 2}'), { 1: 2 });
  assert.deepEqual(value('{1: x, 1: 2}'), { 1: 2 });
  assert.equal(run('x := {1: input.a[i], 1: 2}'),
    '[{"bindings":{"x":{"1":2}},"expressions":[{"text":"x := {1: input.a[i], 1: 2}","value":true}]}]');
  assert.ok(run('{input.x: "a", input.x: "b"}').includes('"value":{"1.0":"b"}'));
});

test('an undefined element makes the whole term undefined', () => {
  for (const query of ['[input.missing, 1]', '{input.missing, 1}', '{input.missing: 1}',
    '{"a": input.missing}', '[[input.missing]]']) {
    assert.equal(run(query), '[]', query);
  }
  assert.equal(rego({ query: '[input, 1]' }), '[]');
});

test('refs enumerate and bind for the elements after them', () => {
  assert.equal(run('x := [input.a[i], i]'),
    '[{"bindings":{"i":0,"x":[10,0]},"expressions":[{"text":"x := [input.a[i], i]","value":true}]},'
    + '{"bindings":{"i":1,"x":[20,1]},"expressions":[{"text":"x := [input.a[i], i]","value":true}]}]');
  assert.equal(run('[i, input.a[i]]'), '[]');
  assert.ok(run('x := {input.a[i]: i}').includes('"x":{"10":0}'));
  assert.ok(run('x := {"a": input.a[i], i: 1}').includes('"x":{"0":1,"a":10}'));
  // In a set the ref sorts before the array term, and the variable before both.
  assert.ok(run('x := {[i], input.a[i]}').includes('"x":[10,[0]]'));
  assert.equal(run('x := {[input.a[i]], i}'), '[]');
  assert.equal(JSON.parse(run('x := [input.a[i], input.a[j]]')).length, 4);
  assert.ok(run('x := [data.d[i], i]').includes('"x":[1.0,0]'));
});

test('indexing a collection term', () => {
  assert.equal(value('[1,2][0]'), 1);
  assert.equal(value('[1,2][1.0]'), 2);
  assert.equal(run('[1,2][1e0]'), '[]');
  assert.equal(value('{"a":1}.a'), 1);
  assert.equal(value('{"a":1}["a"]'), 1);
  assert.ok(run('{1.0,2}[1]').includes('"value":1'));
  assert.equal(value('[[1,2],[3]][0][1]'), 2);
  assert.equal(run('set()[0]'), '[]');
  assert.equal(run('{"a":1}.b'), '[]');
});

test('operators in the first element, and calls as elements', () => {
  assert.deepEqual(value('[1 == 1, 2 < 3]'), [true, true]);
  assert.deepEqual(value('{1 == 1, 2}'), [true, 2]);
  assert.deepEqual(value('{"a": 1 == 1}'), { a: true });
  assert.deepEqual(value('[1 in [1,2], 3]'), [true, 3]);
  assert.deepEqual(value('[1 + 2, count([1,2])]'), [3, 2]);
});

test('what does not parse', () => {
  for (const query of ['[1,,2]', '[,]', '[1 2]', '{1:2,3}', '{1,2:3}', '{,}', '[1']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});

test('collections in rule heads and patterns of landed leaves', () => {
  const modules = ['package t\np contains [1,2] if { true }\np contains {3} if { true }'];
  assert.deepEqual(value('data.t.p', { modules }), [[1, 2], [3]]);
  assert.ok(run('[a, b] := [1, 2]; c := [b, a]').includes('"c":[2,1]'));
});

test('object and set terms as patterns bind their keys and elements', () => {
  assert.ok(run('{k: v} := {"a": 1}').includes('"bindings":{"k":"a","v":1}'));
  assert.ok(run('{[x]: y} := {[1]: 2}').includes('"bindings":{"x":1,"y":2}'));
  assert.ok(run('{{x}: y} := {{1}: 2}').includes('"bindings":{"x":1,"y":2}'));
  assert.equal(JSON.parse(run('{k1: v1, k2: v2} := {"a": 1, "b": 2}')).length, 2);
  assert.ok(run('{x, 2} = {1, 2}').includes('"bindings":{"x":1}'));
  assert.equal(JSON.parse(run('{x, y} = {1, 2}')).length, 2);
  assert.ok(run('[{x, 2}] = [{1, 2}]').includes('"bindings":{"x":1}'));
  assert.ok(run('{"a": {x, 2}} = {"a": {1, 2}}').includes('"bindings":{"x":1}'));
  assert.equal(run('{"a": x} := {"a": 1, "b": 2}'), '[]');
  assert.equal(run('{x, 2} = {2}'), '[]');
});
