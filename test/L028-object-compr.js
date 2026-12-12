// L028-object-compr: object comprehensions `{k: v | body}` and their key conflict (DESIGN.md "The AST",
// "Evaluation", "Errors"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const data = '{"a":[1,2,1],"b":{"x":1,"y":2},"d":{"e":["bar","baz"]}}';
const run = (query, extra = {}) => rego({ query, data, ...extra });
const bindings = (query, extra) => JSON.parse(run(query, extra)).map((row) => JSON.stringify(row.bindings ?? {}));

function conflict(query) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_conflict_error', 'object keys must be unique']);
    return true;
  });
}

test('the key and value under every binding of the body', () => {
  assert.deepEqual(bindings('o = {k: v | v = data.b[k]}'), ['{"o":{"x":1,"y":2}}']);
  assert.deepEqual(bindings('o = {v: k | v = data.b[k]}'), ['{"o":{"1":"x","2":"y"}}']);
  assert.deepEqual(bindings('o = {x: k | data.d[k][_] = x}'), ['{"o":{"bar":"e","baz":"e"}}']);
  assert.deepEqual(bindings('o = {[x]: x | x = data.a[_]}'), ['{"o":{"[1]":1,"[2]":2}}']);
  assert.deepEqual(bindings('o := {k: v | v = data.b[k]}; o[k] = v; k == "y"'), ['{"k":"y","o":{"x":1,"y":2},"v":2}']);
});

test('the same key with the same value stands, with a different one it conflicts', () => {
  assert.deepEqual(bindings('o = {"a": v | v = data.a[_]; v == 1}'), ['{"o":{"a":1}}']);
  assert.deepEqual(bindings('o = {k: 1 | k = data.a[_]}'), ['{"o":{"1":1,"2":1}}']);
  conflict('o = {"a": v | v = data.a[_]}');
  conflict('o = {[1]: v | v = data.a[_]}');
  conflict('o = {k: v | k = "a"; v = data.b[_]}');
});

test('a body that never holds, or an undefined head, gives the empty object', () => {
  assert.deepEqual(bindings('o = {k: v | v = data.zzz[k]}'), ['{"o":{}}']);
  assert.deepEqual(bindings('o = {"a": 1 | false}'), ['{"o":{}}']);
  assert.deepEqual(bindings('o = {input.x: 1 | true}'), ['{"o":{}}']);
  assert.deepEqual(bindings('o = {"a": input.x | true}'), ['{"o":{}}']);
});

test('closure, and bindings made inside do not leak', () => {
  assert.deepEqual(bindings('y = 1; o = {"foo": y | y = 1}'), ['{"o":{"foo":1},"y":1}']);
  assert.deepEqual(bindings('y = 1; o = {"foo": y | y = 2}'), ['{"o":{},"y":1}']);
  assert.deepEqual(bindings('o = {k: v | v = data.b[k]}; k = "z"; v = 9'), ['{"k":"z","o":{"x":1,"y":2},"v":9}']);
  assert.deepEqual(bindings('x = 1; o = {"a": y | some x; x = 2; y = x}'), ['{"o":{"a":2},"x":1}']);
  assert.deepEqual(bindings('x = 1; o = {"a": x | x := 2}'), ['{"o":{"a":2},"x":1}']);
});

test('nested comprehensions', () => {
  assert.deepEqual(bindings('o = {x: y | z = {i: q | i = data.b[q]}; x = z[y]}'), ['{"o":{"x":1,"y":2}}']);
  assert.deepEqual(bindings('o = {"a": {k: v | v = data.b[k]} | true}'), ['{"o":{"a":{"x":1,"y":2}}}']);
});

test('in a rule, and as a default', () => {
  const modules = ['package test\n\np := {k: v | v = data.b[k]}\n\ndefault q := {x: k | data.d[k][_] = x}\n'];
  assert.deepEqual(bindings('data.test.p = o; data.test.q = r', { modules }), ['{"o":{"x":1,"y":2},"r":{"bar":"e","baz":"e"}}']);
});

test('an empty body is a parse error', () => {
  assert.throws(() => run('o = {k: v | }'), (err) => err.name === 'RegoError' && err.code === 'rego_parse_error');
});
