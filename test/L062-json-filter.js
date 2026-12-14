// L062-json-filter: `json.filter(object, paths)` unit tests matching OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalExpr(query, opts = {}) {
  const rows = JSON.parse(rego({ query, ...opts }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

test('json.filter selects paths from sets, arrays, shared roots, and conflicts', () => {
  const tree = { a: { b: { c: 7, d: 8, x: 0 } }, e: 9 };
  assert.deepEqual(
    evalExpr(`json.filter(${JSON.stringify(tree)}, {"a/b/c"})`),
    { a: { b: { c: 7 } } },
  );
  assert.deepEqual(
    evalExpr(`json.filter(${JSON.stringify(tree)}, {"a/b/c", "e"})`),
    { a: { b: { c: 7 } }, e: 9 },
  );
  assert.deepEqual(
    evalExpr(`json.filter(${JSON.stringify(tree)}, ["a/b/c", "e"])`),
    { a: { b: { c: 7 } }, e: 9 },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": {"b": {"c": 7, "d": 8}, "e": 9}}, {"a/b/c", "a/e"})'),
    { a: { b: { c: 7 }, e: 9 } },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": {"b": 7}}, {"a", "a/b"})'),
    { a: { b: 7 } },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": {"b": 7, "c": 8}}, {"a/b", "a"})'),
    { a: { b: 7, c: 8 } },
  );
  assert.deepEqual(
    evalExpr(`json.filter(${JSON.stringify(tree)}, {["a", "b", "c"], ["a", "b", "d"]})`),
    { a: { b: { c: 7, d: 8 } } },
  );
  assert.deepEqual(
    evalExpr(`json.filter(${JSON.stringify(tree)}, {"a/b/d", ["a", "b", "c"]})`),
    { a: { b: { c: 7, d: 8 } } },
  );
  assert.deepEqual(evalExpr('json.filter({"a": 7}, set())'), {});
  assert.deepEqual(evalExpr('json.filter({"a": 7}, [])'), {});
  assert.deepEqual(evalExpr('json.filter({}, {"a/b"})'), {});
});

test('json.filter navigates arrays, sets, non-string keys, scalars, and idempotency', () => {
  assert.deepEqual(
    evalExpr('json.filter({"a": [{"b": 7, "c": 8}, {"d": 9}]}, {"a/0/b", "a/1"})'),
    { a: [{ b: 7 }, { d: 9 }] },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": [{"1": ["b", "c", "d"]}, {"x": "y"}]}, {"a/0/1/2"})'),
    { a: [{ 1: ['d'] }] },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": [10, 20, 30]}, [["a", "1"], ["a", 2], "a/01", "a/-1"])'),
    { a: [20] },
  );
  assert.deepEqual(
    evalExpr('json.filter({"s": {"k", "m"}, "objs": {{"p": 1, "q": 2}, {"p": 3}}}, ["s/m", ["objs", {"p": 1, "q": 2}, "p"]])'),
    { s: ['m'], objs: [{ p: 1 }] },
  );
  assert.deepEqual(
    evalExpr('json.filter({1: "num", "1": "str", true: "yes", [1, 2]: "arr"}, [[1], [true], [[1, 2]]])'),
    { 1: 'num', true: 'yes', '[1,2]': 'arr' },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a": 1, "b": true, "c": {"d": 2}}, ["a/nested", "b/sub", "c/missing"])'),
    { a: 1, b: true, c: {} },
  );
  const idemMod = [
    'package idem',
    'ok if {',
    '  src := {"a": {"b": 2, "c": 3}}',
    '  json.filter(src, {"a/b"}, {"a": {"b": 2}})',
    '  json.filter(src, {"a/c"}, {"a": {"c": 3}})',
    '  src == {"a": {"b": 2, "c": 3}}',
    '}',
  ].join('\n');
  const rows = JSON.parse(rego({ modules: [idemMod], query: 'data.idem.ok' }));
  assert.equal(rows[0].expressions[0].value, true);
});

test('json.filter normalizes slashes, empty segments, and ~0/~1 pointer escapes', () => {
  assert.deepEqual(evalExpr('json.filter({"a": 1, "": 2}, [""])'), {});
  assert.deepEqual(evalExpr('json.filter({"a": 1, "": 2}, ["/"])'), { '': 2 });
  assert.deepEqual(evalExpr('json.filter({"a": 1, "": {"a": 2}}, ["//a"])'), { a: 1 });
  assert.deepEqual(evalExpr('json.filter({"a": {"": 1, "b": 2}}, ["a/"])'), { a: { '': 1 } });
  assert.deepEqual(evalExpr('json.filter({"a": {"": {"b": 1}, "b": 2}}, ["a//b"])'), { a: { '': { b: 1 } } });
  assert.deepEqual(evalExpr('json.filter({"a": 1, "": 2}, [[]])'), {});
  assert.deepEqual(evalExpr('json.filter({"a": 1, "": 2}, [[""]])'), { '': 2 });
  assert.deepEqual(
    evalExpr('json.filter({"a/b": 1, "a~b": 2, "a~1b": 3, "a~2b": 4}, ["a~1b", "a~0b", "a~01b", "a~2b"])'),
    { 'a/b': 1, 'a~b': 2, 'a~1b': 3, 'a~2b': 4 },
  );
  assert.deepEqual(
    evalExpr('json.filter({"a/b": 1, "a~1b": 2}, [["a~1b"]])'),
    { 'a~1b': 2 },
  );
});

test('json.filter validates operands dynamically under strict and non-strict settings', () => {
  const badObj = { input: JSON.stringify({ obj: [1, 2], paths: ['0'] }), strict: true };
  assert.throws(
    () => evalExpr('json.filter(input.obj, input.paths)', badObj),
    (err) => err.code === 'eval_type_error' && err.message.includes('operand 1 must be object but got array'),
  );
  assert.equal(evalExpr('json.filter(input.obj, input.paths)', { ...badObj, strict: false }), undefined);

  const badPaths = { input: JSON.stringify({ obj: { a: 1 }, paths: 'a' }), strict: true };
  assert.throws(
    () => evalExpr('json.filter(input.obj, input.paths)', badPaths),
    (err) => err.code === 'eval_type_error' && err.message.includes('operand 2 must be one of {set, array} but got string'),
  );

  const badElem = { input: JSON.stringify({ obj: { a: 1 }, paths: [123] }), strict: true };
  assert.throws(
    () => evalExpr('json.filter(input.obj, input.paths)', badElem),
    (err) =>
      err.code === 'eval_type_error'
      && err.message.includes('operand 2 must be one of {set, array} containing string paths or array of path segments but got number'),
  );
  assert.equal(evalExpr('json.filter(input.obj, input.paths)', { ...badElem, strict: false }), undefined);
});
