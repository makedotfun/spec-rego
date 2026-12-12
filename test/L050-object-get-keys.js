// L050-object-get-keys: object.get (a key or a path) and object.keys (DESIGN.md "Builtins", "Where OPA
// v1.23.0 decides"). Expected outcomes are OPA v1.23.0's. Sets print as JSON arrays in compare() order
// (L006-result), so a keys result reads as the sorted array of its keys below.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bindings = (query, extra) => JSON.parse(run(query, extra)).map((row) => JSON.stringify(row.bindings ?? {}));

function strictError(query, input, message) {
  assert.throws(() => rego({ query, input, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('object.get with a single key: found and not found', () => {
  assert.deepEqual(bindings('x := object.get({"a": "b"}, "a", "c")'), ['{"x":"b"}']);
  assert.deepEqual(bindings('x := object.get({"a": "b"}, "c", "c")'), ['{"x":"c"}']);
  assert.deepEqual(bindings('x := object.get({}, "a", 2)'), ['{"x":2}']);
});

test('object.get with a number key, by value', () => {
  assert.deepEqual(bindings('x := object.get({1: 2}, 1, 3)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({1: 2}, 2, 3)'), ['{"x":3}']);
  assert.deepEqual(bindings('x := object.get({1: "v"}, 1.0, "d")'), ['{"x":"v"}']);
});

test('object.get gives the stored value, or the default as it stands', () => {
  assert.deepEqual(bindings('x := object.get({"a": {"b": "c"}}, "a", true)'), ['{"x":{"b":"c"}}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": "c"}}, "b", true)'), ['{"x":true}']);
  assert.deepEqual(bindings('x := object.get({}, "a", {"d": [1, 2]})'), ['{"x":{"d":[1,2]}}']);
});

test('a non-array second operand is one key, however composite', () => {
  assert.deepEqual(bindings('x := object.get({{"a": 1}: "v"}, {"a": 1}, "d")'), ['{"x":"v"}']);
  assert.deepEqual(bindings('x := object.get({{"a"}: 7}, {"a"}, 0)'), ['{"x":7}']);
  assert.deepEqual(bindings('x := object.get({[1, 2]: "v"}, [1, 2], "d")'), ['{"x":"d"}']); // an array is a path
});

test('object.get with a path: the empty path is the object itself', () => {
  assert.deepEqual(bindings('x := object.get({"a": 1}, [], 2)'), ['{"x":{"a":1}}']);
  assert.deepEqual(bindings('x := object.get({}, [], 2)'), ['{"x":{}}']);
});

test('object.get with paths of one, two and three steps', () => {
  assert.deepEqual(bindings('x := object.get({"a": 1}, ["a"], 2)'), ['{"x":1}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": 1}}, ["a", "b"], 2)'), ['{"x":1}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": {"c": 1}}}, ["a", "b", "c"], 2)'), ['{"x":1}']);
});

test('a path that reads nothing at some step gives the default', () => {
  assert.deepEqual(bindings('x := object.get({"a": 1}, ["b"], 2)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": 1}}, ["b", "a"], 2)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": {"c": 1}}}, ["a", "b", "a"], 2)'), ['{"x":2}']);
});

test('path steps may be keys of any type', () => {
  assert.deepEqual(bindings('x := object.get({1: {"b": {[1, 2, 3]: 1}}}, [1, "b", [1, 2, 3]], 2)'), ['{"x":1}']);
  assert.deepEqual(bindings('x := object.get({1: "v"}, [1.0], "d")'), ['{"x":"v"}']);
});

test('a path step into a scalar, or a non-index step into an array, gives the default', () => {
  assert.deepEqual(bindings('x := object.get({"a": 5}, ["a", "b"], 2)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({"a": {"b": [1, 2, 3]}}, ["a", "b", "a"], 2)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({"a": null}, ["a", 0], 2)'), ['{"x":2}']);
});

test('a path steps into arrays by integer index', () => {
  assert.deepEqual(bindings('x := object.get({"a": {"b": [{"c": 1}]}}, ["a", "b", 0, "c"], 2)'), ['{"x":1}']);
  assert.deepEqual(bindings('x := object.get({"a": [10, 20]}, ["a", 1], 99)'), ['{"x":20}']);
  assert.deepEqual(bindings('x := object.get({"a": [10, 20]}, ["a", 1.0], 99)'), ['{"x":20}']);
});

test('an array index out of range, negative or fractional gives the default', () => {
  assert.deepEqual(bindings('x := object.get({"a": {"b": [{"c": 1}]}}, ["a", "b", 1, "c"], 2)'), ['{"x":2}']);
  assert.deepEqual(bindings('x := object.get({"a": [10, 20]}, ["a", 2], 99)'), ['{"x":99}']);
  assert.deepEqual(bindings('x := object.get({"a": [10, 20]}, ["a", -1], 99)'), ['{"x":99}']);
  assert.deepEqual(bindings('x := object.get({"a": [10, 20]}, ["a", 0.5], 99)'), ['{"x":99}']);
});

test('object.keys gives the set of keys', () => {
  assert.deepEqual(bindings('x := object.keys({"a": 1, "b": 2})'), ['{"x":["a","b"]}']);
  assert.deepEqual(bindings('x := object.keys({1: 1, 2: 2})'), ['{"x":[1,2]}']);
  assert.deepEqual(bindings('x := object.keys({})'), ['{"x":[]}']);
  assert.deepEqual(bindings('x := object.keys({"a": 1, "b": 2}); x = {"b", "a"}'), ['{"x":["a","b"]}']);
  assert.deepEqual(bindings('x := object.keys({"a": 1}); x = ["a"]'), []);
});

test('object.keys keeps composite keys as they stand, in compare() order', () => {
  assert.deepEqual(bindings('x := object.keys({{"a": 1}: 1, {"b": 2}: 2})'), ['{"x":[{"a":1},{"b":2}]}']);
  assert.deepEqual(bindings('x := object.keys({{"a"}: 1, {"b"}: 2})'), ['{"x":[["a"],["b"]]}']);
  assert.deepEqual(bindings('x := object.keys({["a"]: 1, ["b"]: 2})'), ['{"x":[["a"],["b"]]}']);
  assert.deepEqual(bindings('x := object.keys({1: "n", "a": "s", true: "b"})'), ['{"x":[true,1,"a"]}']);
});

test('a non-object first operand is an eval_type_error in strict mode', () => {
  strictError('x := object.get(input.obj, ["a"], 2)', '{"obj":"s"}', 'object.get: operand 1 must be object but got string');
  strictError('x := object.get(input.obj, "a", 2)', '{"obj":[1]}', 'object.get: operand 1 must be object but got array');
  strictError('x := object.keys(input.obj)', '{"obj":"s"}', 'object.keys: operand 1 must be object but got string');
  strictError('x := object.keys(input.obj)', '{"obj":3}', 'object.keys: operand 1 must be object but got number');
});

test('a non-object first operand leaves the call undefined outside strict mode', () => {
  assert.deepEqual(bindings('x := object.get(input.obj, ["a"], 2)', { input: '{"obj":"s"}' }), []);
  assert.deepEqual(bindings('x := object.keys(input.obj)', { input: '{"obj":"s"}' }), []);
});
