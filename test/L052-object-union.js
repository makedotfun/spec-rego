// L052-object-union: object.union and object.union_n, the recursive merge
// (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function valueOf(query, input) {
  const rows = JSON.parse(rego({ query, input }));
  assert.equal(rows.length, 1, query);
  return rows[0].bindings.x;
}

function strictError(query, input, message) {
  assert.throws(
    () => rego({ query, input, strict: true }),
    (err) => err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === message,
    query,
  );
}

test('object.union merges disjoint keys and the right side wins a conflict', () => {
  assert.deepEqual(valueOf('x := object.union({}, {})'), {});
  assert.deepEqual(valueOf('x := object.union({}, {"a": 1})'), { a: 1 });
  assert.deepEqual(valueOf('x := object.union({"a": 1}, {})'), { a: 1 });
  assert.deepEqual(valueOf('x := object.union({"a": 1}, {"b": 2})'), { a: 1, b: 2 });
  assert.deepEqual(valueOf('x := object.union({"a": 1}, {"a": 2})'), { a: 2 });
  assert.deepEqual(valueOf('x := object.union({"a": 1, "b": 1}, {"a": 2, "c": 2})'),
    { a: 2, b: 1, c: 2 });
  assert.deepEqual(valueOf('object.union({"a": 1}, {"b": 2}, x)'), { a: 1, b: 2 });
});

test('nested objects merge recursively, however deep', () => {
  assert.deepEqual(
    valueOf('x := object.union({"a": {"b": 1, "c": 1}}, {"a": {"c": 2, "d": 2}})'),
    { a: { b: 1, c: 2, d: 2 } },
  );
  assert.deepEqual(
    valueOf('x := object.union({"a": {"b": {"c": 1, "d": 1}}}, {"a": {"b": {"d": 2, "e": 2}}})'),
    { a: { b: { c: 1, d: 2, e: 2 } } },
  );
  assert.deepEqual(valueOf('x := object.union({"a": {}}, {"a": {"b": 1}})'), { a: { b: 1 } });
  assert.deepEqual(valueOf('x := object.union({"a": {"b": 1}}, {"a": {}})'), { a: { b: 1 } });
  assert.deepEqual(
    valueOf('x := object.union(input.a, input.b)', '{"a":{"x":{"p":1}},"b":{"x":{"q":2},"y":3}}'),
    { x: { p: 1, q: 2 }, y: 3 },
  );
});

test('a conflict that is not object against object is won by the right value whole', () => {
  assert.deepEqual(valueOf('x := object.union({"a": {"b": 1}}, {"a": 2})'), { a: 2 });
  assert.deepEqual(valueOf('x := object.union({"a": 1}, {"a": {"b": 2}})'), { a: { b: 2 } });
  assert.deepEqual(valueOf('x := object.union({"a": [1, 2]}, {"a": [3]})'), { a: [3] });
  assert.deepEqual(valueOf('x := object.union({"a": {1, 2}}, {"a": {3}})'), { a: [3] });
  assert.deepEqual(valueOf('x := object.union({"a": {"b": 1}}, {"a": null})'), { a: null });
  assert.deepEqual(valueOf('x := object.union({"a": null}, {"a": {"b": 1}})'), { a: { b: 1 } });
});

test('keys may be any value, match by value, and keep the left spelling', () => {
  assert.deepEqual(valueOf('x := object.union({1: "a", true: 1}, {2: "b", true: 2})'),
    { 1: 'a', 2: 'b', true: 2 });
  assert.deepEqual(valueOf('x := object.union({[1]: {"a": 1}}, {[1.0]: {"b": 2}})'),
    { '[1]': { a: 1, b: 2 } });
  const text = rego({ query: 'x := object.union({1.0: "a"}, {1: "b"})' });
  assert.match(text, /"x":\{"1\.0":"b"\}/);
  assert.deepEqual(valueOf('x := object.union({{1, 2}: "a"}, {{2, 1}: "b"})'),
    { '[1,2]': 'b' });
});

test('object.union_n folds the merge over an array, later objects winning', () => {
  assert.deepEqual(valueOf('x := object.union_n([])'), {});
  assert.deepEqual(valueOf('x := object.union_n([{}])'), {});
  assert.deepEqual(valueOf('x := object.union_n([{"a": 1}])'), { a: 1 });
  assert.deepEqual(valueOf('x := object.union_n([{"a": 1}, {"b": 2}, {"a": 3}])'),
    { a: 3, b: 2 });
  assert.deepEqual(
    valueOf('x := object.union_n([{"a": {"x": 1}}, {"a": {"y": 2}}, {"a": {"x": 3}}])'),
    { a: { x: 3, y: 2 } },
  );
  assert.deepEqual(valueOf('x := object.union_n([{"a": {"x": 1}}, {"a": 2}])'), { a: 2 });
  assert.deepEqual(valueOf('x := object.union_n(input)', '[{"a":1},{"a":2,"b":3}]'),
    { a: 2, b: 3 });
  assert.deepEqual(valueOf('object.union_n([{"a": 1}, {"b": 2}], x)'), { a: 1, b: 2 });
});

test('in rules, and with an undefined operand', () => {
  const modules = ['package test\np := object.union({"a": {"b": 1}}, input.extra)\n'];
  const out = rego({ modules, query: 'data.test.p = x', input: '{"extra":{"a":{"c":2}}}' });
  assert.deepEqual(JSON.parse(out).map((row) => row.bindings.x), [{ a: { b: 1, c: 2 } }]);
  assert.equal(rego({ query: 'x := object.union(input.missing, {})', input: '{}' }), '[]');
  assert.equal(rego({ query: 'x := object.union_n(input.missing)', input: '{}' }), '[]');
});

test('a wrong operand type is eval_type_error, operand 1 before operand 2', () => {
  strictError('x := object.union(input.a, input.b)', '{"a":[],"b":1}',
    'object.union: operand 1 must be object but got array');
  strictError('x := object.union({"a": 1}, input.b)', '{"b":[1]}',
    'object.union: operand 2 must be object but got array');
  strictError('x := object.union({}, input.b)', '{"b":null}',
    'object.union: operand 2 must be object but got null');
  strictError('x := object.union(input.a, {})', '{"a":"s"}',
    'object.union: operand 1 must be object but got string');
  strictError('x := object.union_n(input.a)', '{"a":{"x":1}}',
    'object.union_n: operand 1 must be array but got object');
  strictError('x := object.union_n(input.a)', '{"a":1}',
    'object.union_n: operand 1 must be array but got number');
});

test('a non-object element of object.union_n is named in array order', () => {
  strictError('x := object.union_n(input)', '[{"a":1},"baz"]',
    'object.union_n: operand 1 must be array of objects but got array containing string');
  strictError('x := object.union_n(input)', '[1,"s"]',
    'object.union_n: operand 1 must be array of objects but got array containing number');
  strictError('x := object.union_n(input)', '[[],{}]',
    'object.union_n: operand 1 must be array of objects but got array containing array');
  strictError('x := object.union_n([{}, input.a])', '{"a":true}',
    'object.union_n: operand 1 must be array of objects but got array containing boolean');
});

test('without strict builtin errors a bad operand only leaves the call undefined', () => {
  assert.equal(rego({ query: 'x := object.union(input.a, {})', input: '{"a":1}' }), '[]');
  assert.equal(rego({ query: 'x := object.union_n(input)', input: '[1]' }), '[]');
});
