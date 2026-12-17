// L051-object-remove-filter: object.remove and object.filter (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: the keys operand is an array or set of keys, or an object whose top-level keys alone count
// (its values, nested or not, are ignored); only the top level of the object is touched, keys match by
// value, and the operand object is left unchanged.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { input = '{}', strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};
const runBody = (body) => {
  const modules = [`package test\np if {\n${body}\n}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x' })).map((row) => row.bindings.x);
};
const fails = (expr, message, input) => {
  assert.throws(() => run(expr, { input, strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, message);
    return true;
  });
};

test('object.filter keeps only the named keys, from a set, an array or an object', () => {
  assert.deepEqual(run('object.filter({"a": 1, "b": 2, "c": 3, "e": 9}, {"a", "e"})'), [{ a: 1, e: 9 }]);
  assert.deepEqual(run('object.filter({"a": 1, "b": 2, "c": 3, "e": 9}, ["e", "a", "a"])'), [{ a: 1, e: 9 }]);
  assert.deepEqual(run('object.filter({"a": 1, "b": 2, "c": 3, "e": 9}, {"a": "foo", "e": ""})'), [{ a: 1, e: 9 }]);
  // A kept key's value stands whole, however deeply nested.
  assert.deepEqual(run('object.filter({"a": {"b": {"c": 7, "d": 8}}, "e": 9}, {"a"})'),
    [{ a: { b: { c: 7, d: 8 } } }]);
  // An object of keys contributes its top-level keys only; nested values name no path.
  assert.deepEqual(run('object.filter({"a": {"b": 1, "c": 2}, "d": 3}, {"a": {"b": true}})'),
    [{ a: { b: 1, c: 2 } }]);
});

test('object.remove drops the named keys, from a set, an array or an object', () => {
  assert.deepEqual(run('object.remove({"a": 1, "b": {"c": 3}, "d": 4}, {"b", "d"})'), [{ a: 1 }]);
  assert.deepEqual(run('object.remove({"a": 1, "b": {"c": 3}, "d": 4}, ["d", "b", "b"])'), [{ a: 1 }]);
  assert.deepEqual(run('object.remove({"a": 1, "b": {"c": 3}, "d": 4}, {"b": 1, "d": ""})'), [{ a: 1 }]);
  // The nested keys object still removes the whole top-level key "a".
  assert.deepEqual(run('object.remove({"a": {"b": {"c": 2}}, "x": 123}, {"a": {"b": {"foo": "bar"}}})'),
    [{ x: 123 }]);
});

test('empty operands and keys the object does not hold', () => {
  for (const keys of ['set()', '[]', '{}']) {
    assert.deepEqual(run(`object.filter({"a": 7}, ${keys})`), [{}]);
    assert.deepEqual(run(`object.remove({"a": 7}, ${keys})`), [{ a: 7 }]);
  }
  assert.deepEqual(run('object.filter({}, {"a"})'), [{}]);
  assert.deepEqual(run('object.remove({}, {"a", "b"})'), [{}]);
  assert.deepEqual(run('object.filter({"a": 1}, {"z"})'), [{}]);
  assert.deepEqual(run('object.remove({"a": 1, "b": {"c": 3}}, {"z"})'), [{ a: 1, b: { c: 3 } }]);
});

test('keys of any type match by value', () => {
  assert.deepEqual(run('object.filter({"a": 1, [[7]]: 2}, {[[7]]}) == {[[7]]: 2}'), [true]);
  assert.deepEqual(run('object.remove({"a": 1, [[7]]: 2}, {[[7]]})'), [{ a: 1 }]);
  assert.deepEqual(run('object.filter({1: "a", 2: "b"}, [1.0]) == {1: "a"}'), [true]);
  assert.deepEqual(run('object.remove({1: "a", 2: "b"}, {"x": 1}) == {1: "a", 2: "b"}'), [true]);
  assert.deepEqual(run('object.filter({true: 1, null: 2, "s": 3}, {null, true}) == {true: 1, null: 2}'), [true]);
  assert.deepEqual(run('object.remove({{"k": 1}: "a", {1, 2}: "b", "s": 3}, [{"k": 1}, {2, 1}])'), [{ s: 3 }]);
});

test('the operand object is unchanged and repeated calls agree', () => {
  assert.deepEqual(runBody([
    'obj := {"a": 1, "b": 2, "c": 3}',
    'object.filter(obj, {"a"}) == {"a": 1}',
    'object.remove(obj, {"a"}) == {"b": 2, "c": 3}',
    'object.filter(obj, {"b"}) == {"b": 2}',
    'object.remove(obj, {"b"}) == {"a": 1, "c": 3}',
    'obj == {"a": 1, "b": 2, "c": 3}',
  ].join('\n')), [true]);
  assert.deepEqual(run('object.remove(object.filter({"a": 1, "b": 2, "c": 3}, {"a", "b"}), {"b"})'), [{ a: 1 }]);
});

test('a wrong operand type is eval_type_error in OPA\'s words, operand 1 first', () => {
  const badObjects = [['[]', 'array'], ['true', 'boolean'], ['1', 'number'], ['"s"', 'string'], ['null', 'null']];
  const badKeys = [['"s"', 'string'], ['true', 'boolean'], ['1', 'number'], ['null', 'null']];
  for (const name of ['object.filter', 'object.remove']) {
    for (const [value, type] of badObjects) {
      fails(`${name}(input.x, {"a"})`, `${name}: operand 1 must be object but got ${type}`, `{"x":${value}}`);
    }
    for (const [value, type] of badKeys) {
      fails(`${name}({"a": 1}, input.x)`,
        `${name}: operand 2 must be one of {object, set, array} but got ${type}`, `{"x":${value}}`);
    }
    // Both operands wrong: operand 1 is the one reported.
    fails(`${name}(input.x, input.y)`, `${name}: operand 1 must be object but got array`, '{"x":[],"y":"s"}');
    // Not strict, the call is only undefined.
    assert.deepEqual(run(`${name}(input.x, {"a"})`, { input: '{"x":[]}' }), []);
    assert.deepEqual(run(`${name}({"a": 1}, input.x)`, { input: '{"x":"s"}' }), []);
  }
});
