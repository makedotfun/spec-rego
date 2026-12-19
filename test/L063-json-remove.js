// L063-json-remove edge-case tests matching OPA v1.23.0 semantics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function singleResult(query, extra = {}) {
  const parsed = JSON.parse(rego({ query, ...extra }));
  assert.equal(parsed.length, 1);
  return parsed[0].expressions[0].value;
}

test('json.remove preserves object on empty paths and handles slash/escape rules', () => {
  assert.deepEqual(singleResult('json.remove({"a": 1, "b": 2}, [])'), { a: 1, b: 2 });
  assert.deepEqual(singleResult('json.remove({"a": 1, "b": 2}, set())'), { a: 1, b: 2 });
  assert.deepEqual(singleResult('json.remove({"a": 1, "": 9}, [""])'), { '': 9, a: 1 });
  assert.deepEqual(singleResult('json.remove({"a": 1, "": 9}, ["/"])'), { a: 1 });
  assert.deepEqual(singleResult('json.remove({"a": {"": 5, "b": 6}}, ["//a/"])'), { a: { b: 6 } });
  assert.deepEqual(
    singleResult('json.remove({"a/b": 1, "c~d": 2, "~1": 3, "keep": 4}, ["a~1b", "c~0d", "~01"])'),
    { keep: 4 },
  );
});

test('json.remove shifts arrays, removes set members, and respects overlapping paths', () => {
  assert.deepEqual(singleResult('json.remove({"a": {"x": 1, "y": 2}, "b": 3}, ["a/x", "a"])'), { b: 3 });
  assert.deepEqual(singleResult('json.remove({"a": {"x": 1, "y": 2}, "b": 3}, ["a", "a/x"])'), { b: 3 });
  assert.deepEqual(singleResult('json.remove({"a": 42}, ["a/b"])'), { a: 42 });
  assert.deepEqual(singleResult('json.remove({"arr": [10, 20, 30, 40]}, ["arr/1", "arr/3"])'), { arr: [10, 30] });
  assert.deepEqual(
    singleResult('json.remove({"arr": [{"k": 1, "m": 2}, {"k": 3}]}, ["arr/0/k"])'),
    { arr: [{ m: 2 }, { k: 3 }] },
  );
  assert.deepEqual(singleResult('json.remove({"arr": [10, 20]}, [["arr", 0]])'), { arr: [10, 20] });
  assert.deepEqual(singleResult('json.remove({"s": {"a", "b", "c"}}, {"s/b"})'), { s: ['a', 'c'] });
  assert.deepEqual(singleResult('json.remove({1: "one", "k": "v"}, [[1]])'), { k: 'v' });
});

test('json.remove output binding and strict/non-strict type error reporting', () => {
  const res = JSON.parse(rego({ query: 'json.remove({"x": 1, "y": 2}, ["x"], out)' }));
  assert.deepEqual(res[0].bindings, { out: { y: 2 } });
  assert.equal(rego({ query: 'json.remove(input.o, ["0"])', input: '{"o": [1, 2]}', strict: false }), '[]');
  assert.throws(
    () => rego({ query: 'json.remove(input.o, ["0"])', input: '{"o": [1, 2]}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.remove: operand 1 must be object but got array',
  );
  assert.throws(
    () => rego({ query: 'json.remove({}, input.p)', input: '{"p": {"a": 1}}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.remove: operand 2 must be one of {set, array} but got object',
  );
  assert.throws(
    () => rego({ query: 'json.remove({}, input.p)', input: '{"p": [true]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got boolean',
  );
});
