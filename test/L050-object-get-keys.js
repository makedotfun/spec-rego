import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('object.get by key and by path, the default where missing', () => {
  assert.equal(run('x := object.get({"a": "b"}, "a", "c")'),
    bound('x := object.get({"a": "b"}, "a", "c")', '"b"'));
  assert.equal(run('x := object.get({"a": {"b": 1}}, ["a", "b"], 2)'),
    bound('x := object.get({"a": {"b": 1}}, ["a", "b"], 2)', '1'));
  assert.equal(run('x := object.get({"a": 1}, ["b"], 2)'),
    bound('x := object.get({"a": 1}, ["b"], 2)', '2'));
  assert.equal(run('x := object.get({"a": 1}, [], 2)'),
    bound('x := object.get({"a": 1}, [], 2)', '{"a":1}'));
  assert.equal(run('x := object.get({"a": [{"c": 1}]}, ["a", 0, "c"], 2)'),
    bound('x := object.get({"a": [{"c": 1}]}, ["a", 0, "c"], 2)', '1'));
});

test('object.keys is the set of keys; a non-object is the operand error', () => {
  assert.equal(run('x := object.keys({"a": 1, "b": 2})'),
    bound('x := object.keys({"a": 1, "b": 2})', '["a","b"]'));
  assert.throws(
    () => run('x := object.keys("s")', { strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'object.keys: operand 1 must be object but got string',
  );
});
