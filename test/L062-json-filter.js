// L062-json-filter edge-case tests matching OPA v1.23.0 semantics.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalVal(query, extra = {}) {
  const rows = JSON.parse(rego({ query, ...extra }));
  assert.equal(rows.length, 1);
  return rows[0].expressions[0].value;
}

test('json.filter handles empty paths, leading/trailing slashes, and pointer escapes', () => {
  assert.deepEqual(evalVal('json.filter({"a": 1, "b": 2}, [])'), {});
  assert.deepEqual(evalVal('json.filter({"a": 1, "b": 2}, set())'), {});
  assert.deepEqual(evalVal('json.filter({"a": 1, "": 9}, [""])'), {});
  assert.deepEqual(evalVal('json.filter({"a": 1, "": 9}, ["/"])'), { '': 9 });
  assert.deepEqual(evalVal('json.filter({"a": {"": 5, "b": 6}}, ["///a/"])'), { a: { '': 5 } });
  assert.deepEqual(
    evalVal('json.filter({"a/b": 1, "c~d": 2, "~1": 3, "/": 4}, ["a~1b", "c~0d", "~01"])'),
    { 'a/b': 1, 'c~d': 2, '~1': 3 },
  );
});

test('json.filter handles overlapping prefixes, scalars, arrays, sets, and non-string keys', () => {
  assert.deepEqual(evalVal('json.filter({"a": {"x": 1, "y": 2}}, ["a/x", "a"])'), { a: { x: 1, y: 2 } });
  assert.deepEqual(evalVal('json.filter({"a": {"x": 1, "y": 2}}, ["a", "a/x"])'), { a: { x: 1, y: 2 } });
  assert.deepEqual(evalVal('json.filter({"a": 42}, ["a/b/c"])'), { a: 42 });
  assert.deepEqual(evalVal('json.filter({"a": null}, ["a/b"])'), { a: null });
  assert.deepEqual(
    evalVal('json.filter({"arr": [{"k": 1, "m": 2}, {"k": 3}]}, ["arr/0/k", "arr/5"])'),
    { arr: [{ k: 1 }] },
  );
  assert.deepEqual(evalVal('json.filter({"arr": [10, 20, 30]}, [["arr", 1]])'), { arr: [] });
  assert.deepEqual(evalVal('json.filter({"arr": [10, 20, 30]}, [["arr", "1"]])'), { arr: [20] });
  assert.deepEqual(evalVal('json.filter({"s": {"x", "y", "z"}}, {"s/y"})'), { s: ['y'] });
  assert.deepEqual(evalVal('json.filter({1: "one", true: "yes", null: "nil"}, [[1], [true], [null]])'), {
    '1': 'one',
    null: 'nil',
    true: 'yes',
  });
});

test('json.filter output argument binding and strict/non-strict operand errors', () => {
  const outRows = JSON.parse(rego({ query: 'json.filter({"a": 1, "b": 2}, ["a"], out)' }));
  assert.deepEqual(outRows[0].bindings, { out: { a: 1 } });
  assert.equal(rego({ query: 'json.filter(input.o, ["a"])', input: '{"o": 123}', strict: false }), '[]');
  assert.throws(
    () => rego({ query: 'json.filter(input.o, ["a"])', input: '{"o": 123}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.filter: operand 1 must be object but got number',
  );
  assert.throws(
    () => rego({ query: 'json.filter({}, input.p)', input: '{"p": "a"}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.filter: operand 2 must be one of {set, array} but got string',
  );
  assert.throws(
    () => rego({ query: 'json.filter({}, input.p)', input: '{"p": [123]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.filter: operand 2 must be one of {set, array} containing string paths or array of path segments but got number',
  );
});
