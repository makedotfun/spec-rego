// L065-json-marshal: json.marshal, Go's encoding/json encoding of a value (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('scalars and numbers keep their text', () => {
  assert.deepEqual(bound('x := json.marshal(null)'), ['null']);
  assert.deepEqual(bound('x := json.marshal(true)'), ['true']);
  assert.deepEqual(bound('x := json.marshal(1.0)'), ['1.0']);
  assert.deepEqual(bound('x := json.marshal(1e3)'), ['1e3']);
  assert.deepEqual(bound('x := json.marshal(123456789012345678901234567890)'),
    ['123456789012345678901234567890']);
  assert.deepEqual(bound('x := json.marshal("foo")'), ['"foo"']);
});

test('arrays, sets and objects', () => {
  assert.deepEqual(bound('x := json.marshal([{"foo": {1, 2, 3}}])'), ['[{"foo":[1,2,3]}]']);
  assert.deepEqual(bound('x := json.marshal({3, 1, 2})'), ['[1,2,3]']);
  assert.deepEqual(bound('x := json.marshal({"b": 1, "a": 2})'), ['{"a":2,"b":1}']);
  assert.deepEqual(bound('x := json.marshal([])'), ['[]']);
  assert.deepEqual(bound('x := json.marshal({})'), ['{}']);
  assert.deepEqual(bound('x := json.marshal(set())'), ['[]']);
});

test('non-string object keys are JSON-encoded, collisions keep the later entry', () => {
  assert.deepEqual(bound('x := json.marshal({1: "a"})'), ['{"1":"a"}']);
  assert.deepEqual(bound('x := json.marshal({1: "a", "1": "b"})'), ['{"1":"b"}']);
  assert.deepEqual(bound('x := json.marshal({[1, 2]: "a"})'), ['{"[1,2]":"a"}']);
  assert.deepEqual(bound('x := json.marshal({true: 1, null: 2})'), ['{"null":2,"true":1}']);
});

test("Go's string escapes, HTML characters included", () => {
  assert.deepEqual(bound('x := json.marshal("<a> & \\"b\\"")'),
    ['"\\u003ca\\u003e \\u0026 \\"b\\""']);
  assert.deepEqual(bound('x := json.marshal("a\\nb\\tc\\\\d")'), ['"a\\nb\\tc\\\\d"']);
  assert.deepEqual(bound('x := json.marshal("\\u0001\\u001f")'), ['"\\u0001\\u001f"']);
  assert.deepEqual(bound('x := json.marshal("\\u2028\\u2029")'), ['"\\u2028\\u2029"']);
});
