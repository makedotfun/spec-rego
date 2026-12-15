// L050-object-get-keys: object.get (a key or a path), object.keys. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings.x);
const value = (query, opts) => run(query, opts)[0];
const fails = (query, input, message) => {
  assert.throws(
    () => run(query, { input, strict: true }),
    (err) => {
      assert.equal(err.code, 'eval_type_error');
      assert.equal(err.message, message);
      return true;
    },
  );
  // Not strict, the same call is simply undefined.
  assert.deepEqual(run(query, { input }), []);
};

test('object.get by a single key of any type', () => {
  assert.equal(value('x = object.get({"a": "b"}, "a", "c")'), 'b');
  assert.equal(value('x = object.get({"a": "b"}, "c", "c")'), 'c');
  assert.equal(value('x = object.get({1: 2}, 1.0, 3)'), 2); // keys match by value, not spelling
  assert.equal(value('x = object.get({1.0: 2}, 1, 3)'), 2);
  assert.equal(value('x = object.get({true: 1, null: 2}, null, 3)'), 2);
  assert.equal(value('x = object.get({{"a": 1}: "obj"}, {"a": 1}, "d")'), 'obj');
  assert.equal(value('x = object.get({{"a"}: "set"}, {"a"}, "d")'), 'set');
  assert.deepEqual(value('x = object.get({"a": {"b": 1}}, "a", true)'), { b: 1 });
  assert.equal(value('x = object.get({}, "a", {"d": [1]})').d[0], 1);
});

test('a stored false or null is found, not the default', () => {
  assert.equal(value('x = object.get({"a": false}, "a", true)'), false);
  assert.equal(value('x = object.get({"a": null}, ["a"], true)'), null);
  assert.equal(value('x = object.get({"a": 0}, ["a"], 9)'), 0);
  assert.equal(value('x = object.get({"a": ""}, ["a"], "d")'), '');
  assert.equal(value('x = object.get({}, "a", false)'), false);
  assert.equal(value('x = object.get({}, "a", null)'), null);
});

test('object.get by a path: nested objects, empty path, misses', () => {
  assert.deepEqual(value('x = object.get({"a": 1}, [], 2)'), { a: 1 });
  assert.deepEqual(value('x = object.get({}, [], 2)'), {});
  assert.equal(value('x = object.get({"a": {"b": {"c": 1}}}, ["a", "b", "c"], 2)'), 1);
  assert.equal(value('x = object.get({"a": {"b": 1}}, ["b", "a"], 2)'), 2);
  assert.equal(value('x = object.get({"a": {"b": 1}}, ["a", "x", "y"], 2)'), 2);
  assert.equal(value('x = object.get({1: {"b": {[1, 2, 3]: 1}}}, [1, "b", [1, 2, 3]], 2)'), 1);
  // A step into a scalar of any type misses, however much path remains.
  for (const scalar of ['1', '"s"', 'true', 'null']) {
    assert.equal(value(`x = object.get({"a": ${scalar}}, ["a", "b"], 2)`), 2);
  }
});

test('an array second operand is a path, never an array key', () => {
  assert.equal(value('x = object.get({[1, 2]: "arr", 1: {2: "path"}}, [1, 2], "d")'), 'path');
  assert.equal(value('x = object.get({[1, 2]: "arr"}, [[1, 2]], "d")'), 'arr');
  assert.equal(value('x = object.get({[]: "empty"}, [[]], "d")'), 'empty');
});

test('a path steps through arrays by integer index only', () => {
  assert.equal(value('x = object.get({"a": [{"c": 1}]}, ["a", 0, "c"], 2)'), 1);
  assert.equal(value('x = object.get({"a": [10, 20]}, ["a", 1], 99)'), 20);
  assert.equal(value('x = object.get({"a": [10, 20]}, ["a", 1.0], 99)'), 20);
  assert.equal(value('x = object.get({"a": [10, 20]}, ["a", 0.00], 99)'), 10);
  assert.equal(value('x = object.get({"a": [10, 20]}, ["a", -0], 99)'), 10);
  assert.equal(value('x = object.get({"a": [[1, 2], [3]]}, ["a", 0, 1], 99)'), 2);
  for (const index of ['2', '-1', '1.5', '1e0', '"0"', 'true', 'null', '[0]', '{"a": 1}', '999999999999999999999999']) {
    assert.equal(value(`x = object.get({"a": [10, 20]}, ["a", ${index}], 99)`), 99, index);
  }
  assert.equal(value('x = object.get({"a": [1, 2, 3]}, ["a", "b"], 99)'), 99);
});

test('a path steps through a set by membership, answering the element', () => {
  assert.equal(value('x = object.get({"a": {10, 20}}, ["a", 10], 99)'), 10);
  assert.equal(value('x = object.get({"a": {10, 20}}, ["a", 30], 99)'), 99);
  assert.equal(value('x = object.get({"a": {{"b": 1}}}, ["a", {"b": 1}, "b"], 99)'), 1);
  assert.equal(value('x = object.get({"a": {[1, 2]}}, ["a", [1, 2], 0], 99)'), 1);
});

test('object.get refuses a non-object first operand, path or key', () => {
  const types = [['"object"', 'string'], ['1', 'number'], ['true', 'boolean'], ['null', 'null'], ['[1]', 'array']];
  for (const [input, type] of types) {
    const message = `object.get: operand 1 must be object but got ${type}`;
    fails('x = object.get(input, "a", 2)', input, message);
    fails('x = object.get(input, ["a"], 2)', input, message);
    fails('x = object.get(input, [], 2)', input, message);
  }
});

test('object.keys is the set of keys, of every type, in OPA order', () => {
  assert.deepEqual(value('x = object.keys({"a": 1, "b": 2})'), ['a', 'b']);
  assert.deepEqual(value('x = object.keys({2: 2, 1: 1})'), [1, 2]);
  assert.deepEqual(value('x = object.keys({})'), []);
  assert.deepEqual(value('x = object.keys({{"a": 1}: 1, {"b": 2}: 2})'), [{ a: 1 }, { b: 2 }]);
  assert.deepEqual(value('x = object.keys({{"a"}: 1, {"b"}: 2})'), [['a'], ['b']]);
  assert.deepEqual(value('x = object.keys({["a"]: 1, ["b"]: 2})'), [['a'], ['b']]);
  assert.deepEqual(
    value('x = object.keys({"b": 1, 1: 2, true: 3, null: 4, [1]: 5, {"a": 1}: 6, {1}: 7})'),
    [null, true, 1, 'b', [1], { a: 1 }, [1]],
  );
  // Keys keep their stored spelling.
  assert.ok(rego({ query: 'x = object.keys({1.0: "a", 2: "b"})' }).includes('"x":[1.0,2]'));
});

test('object.keys refuses a non-object operand', () => {
  const types = [['"object"', 'string'], ['1', 'number'], ['true', 'boolean'], ['null', 'null'], ['[1]', 'array']];
  for (const [input, type] of types) {
    fails('x = object.keys(input)', input, `object.keys: operand 1 must be object but got ${type}`);
  }
});
