// L014-collections: array, object and set terms, `set()`, any value as a key, their elements evaluated
// (DESIGN.md "The parser" and "Evaluation"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[10,20]}';
const run = (query, extra = {}) => rego({ query, input, ...extra });

function parseError(query, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_parse_error', message]);
    return true;
  });
}

test('arrays, objects and sets of scalars, and the empty forms', () => {
  assert.equal(run('x := [1, "a", true, null]'),
    '[{"bindings":{"x":[1,"a",true,null]},"expressions":[{"text":"x := [1, \\"a\\", true, null]","value":true}]}]');
  assert.equal(run('x := []'), '[{"bindings":{"x":[]},"expressions":[{"text":"x := []","value":true}]}]');
  assert.equal(run('x := {}'), '[{"bindings":{"x":{}},"expressions":[{"text":"x := {}","value":true}]}]');
  assert.equal(run('x := {1}'), '[{"bindings":{"x":[1]},"expressions":[{"text":"x := {1}","value":true}]}]');
  assert.equal(run('x := set()'), '[{"bindings":{"x":[]},"expressions":[{"text":"x := set()","value":true}]}]');
  assert.equal(run('x := {"a": 1, "b": [2]}'),
    '[{"bindings":{"x":{"a":1,"b":[2]}},"expressions":[{"text":"x := {\\"a\\": 1, \\"b\\": [2]}","value":true}]}]');
});

test('a trailing comma is allowed in each shape', () => {
  assert.equal(run('x := [1, 2,]'), '[{"bindings":{"x":[1,2]},"expressions":[{"text":"x := [1, 2,]","value":true}]}]');
  assert.equal(run('x := {"a": 1,}'),
    '[{"bindings":{"x":{"a":1}},"expressions":[{"text":"x := {\\"a\\": 1,}","value":true}]}]');
  assert.equal(run('x := {1, 2,}'), '[{"bindings":{"x":[1,2]},"expressions":[{"text":"x := {1, 2,}","value":true}]}]');
});

test('set elements may be composite, and equal elements are one', () => {
  assert.equal(run('x := {{1, 2}, {2, 3}}'),
    '[{"bindings":{"x":[[1,2],[2,3]]},"expressions":[{"text":"x := {{1, 2}, {2, 3}}","value":true}]}]');
  assert.equal(run('x := {[1], [1]}'),
    '[{"bindings":{"x":[[1]]},"expressions":[{"text":"x := {[1], [1]}","value":true}]}]');
  assert.equal(run('x := {set(), {}, []}'),
    '[{"bindings":{"x":[[],{},[]]},"expressions":[{"text":"x := {set(), {}, []}","value":true}]}]');
  assert.equal(run('x := {0, "", false, null, [], {}, set()}'),
    '[{"bindings":{"x":[null,false,0,"",[],{},[]]},"expressions":'
    + '[{"text":"x := {0, \\"\\", false, null, [], {}, set()}","value":true}]}]');
  assert.equal(run('x := {1, 1.0}'), '[{"bindings":{"x":[1]},"expressions":[{"text":"x := {1, 1.0}","value":true}]}]');
  assert.equal(run('x := {1.0, 1}'), '[{"bindings":{"x":[1.0]},"expressions":[{"text":"x := {1.0, 1}","value":true}]}]');
});

test('any value may be an object key; of two equal keys the later value stands', () => {
  assert.equal(run('x := {"a": [1], [1]: 2, {3: 4}: 5, set(): 6}'),
    '[{"bindings":{"x":{"[1]":2,"[]":6,"a":[1],"{\\"3\\":4}":5}},"expressions":'
    + '[{"text":"x := {\\"a\\": [1], [1]: 2, {3: 4}: 5, set(): 6}","value":true}]}]');
  assert.equal(run('x := {"a": 1, "a": 2}'),
    '[{"bindings":{"x":{"a":2}},"expressions":[{"text":"x := {\\"a\\": 1, \\"a\\": 2}","value":true}]}]');
  assert.equal(run('k := "a"; x := {k: 1, k: 2}'),
    '[{"bindings":{"k":"a","x":{"a":2}},"expressions":[{"text":"k := \\"a\\"","value":true},'
    + '{"text":"x := {k: 1, k: 2}","value":true}]}]');
  assert.equal(run('x := {1: "a", 1.0: "b"}'),
    '[{"bindings":{"x":{"1":"b"}},"expressions":[{"text":"x := {1: \\"a\\", 1.0: \\"b\\"}","value":true}]}]');
});

test('elements are evaluated left to right and may bind variables', () => {
  assert.equal(run('x := [input.a[i], i]'),
    '[{"bindings":{"i":0,"x":[10,0]},"expressions":[{"text":"x := [input.a[i], i]","value":true}]},'
    + '{"bindings":{"i":1,"x":[20,1]},"expressions":[{"text":"x := [input.a[i], i]","value":true}]}]');
  assert.equal(run('x := {input.a[i]: i}'),
    '[{"bindings":{"i":0,"x":{"10":0}},"expressions":[{"text":"x := {input.a[i]: i}","value":true}]},'
    + '{"bindings":{"i":1,"x":{"20":1}},"expressions":[{"text":"x := {input.a[i]: i}","value":true}]}]');
  assert.equal(run('x := {input.a[i]}'),
    '[{"bindings":{"i":0,"x":[10]},"expressions":[{"text":"x := {input.a[i]}","value":true}]},'
    + '{"bindings":{"i":1,"x":[20]},"expressions":[{"text":"x := {input.a[i]}","value":true}]}]');
});

test('an undefined element, key or value leaves the term undefined', () => {
  assert.equal(run('x := [input.missing]'), '[]');
  assert.equal(run('x := {input.missing}'), '[]');
  assert.equal(run('x := {input.missing: 1}'), '[]');
  assert.equal(run('x := {1: input.missing}'), '[]');
});

test('collections nest, and a ref may walk into one', () => {
  assert.equal(run('x := [1, [2, {3, {"a": {4}}}]]'),
    '[{"bindings":{"x":[1,[2,[3,{"a":[4]}]]]},"expressions":'
    + '[{"text":"x := [1, [2, {3, {\\"a\\": {4}}}]]","value":true}]}]');
  assert.equal(run('x := [1, 2][0]'), '[{"bindings":{"x":1},"expressions":[{"text":"x := [1, 2][0]","value":true}]}]');
  assert.equal(run('x := {"a": 1}.a'), '[{"bindings":{"x":1},"expressions":[{"text":"x := {\\"a\\": 1}.a","value":true}]}]');
  assert.equal(run('x := {1, 2}[1]'), '[{"bindings":{"x":1},"expressions":[{"text":"x := {1, 2}[1]","value":true}]}]');
  assert.equal(run('x := [[1, 2], [3]][1][0]'),
    '[{"bindings":{"x":3},"expressions":[{"text":"x := [[1, 2], [3]][1][0]","value":true}]}]');
  assert.equal(run('x := {[1, 2]: "v"}[[1, 2]]'),
    '[{"bindings":{"x":"v"},"expressions":[{"text":"x := {[1, 2]: \\"v\\"}[[1, 2]]","value":true}]}]');
});

test('a malformed collection is a parse error', () => {
  parseError('x := [1 2]', 'expected "]", got "2"');
  parseError('x := {"a": 1, 2}', 'expected ":", got "}"');
  parseError('x := {1, 2: 3}', 'expected "}", got ":"');
});

test('one leading comma is allowed, as OPA has it', () => {
  assert.equal(run('x := [, 1, 2]'), '[{\"bindings\":{\"x\":[1,2]},\"expressions\":[{\"text\":\"x := [, 1, 2]\",\"value\":true}]}]');
  assert.equal(run('x := {, 1}'), '[{\"bindings\":{\"x\":[1]},\"expressions\":[{\"text\":\"x := {, 1}\",\"value\":true}]}]');
  assert.deepEqual(JSON.parse(run('x := {, "a": 1}'))[0].bindings, { x: { a: 1 } });
  parseError('x := [,]', 'unexpected token "]"');
  parseError('x := set ()', 'unexpected token ")"');
});

test('a builtin error in an element leaves the term undefined, unless strict', () => {
  assert.equal(run('x := [1/0]'), '[]');
  assert.equal(run('x := {1/0}'), '[]');
  assert.equal(run('x := {1/0: 1}'), '[]');
  assert.equal(run('x := {"a": 1/0}'), '[]');
  assert.throws(() => run('x := [1/0]', { strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === 'div: divide by zero');
});

test('an element may read a variable a later element binds', () => {
  assert.equal(run('x := [i, input.a[i]]'),
    '[{\"bindings\":{\"i\":0,\"x\":[0,10]},\"expressions\":[{\"text\":\"x := [i, input.a[i]]\",\"value\":true}]},'
    + '{\"bindings\":{\"i\":1,\"x\":[1,20]},\"expressions\":[{\"text\":\"x := [i, input.a[i]]\",\"value\":true}]}]');
  assert.equal(run('x := {i: input.a[i]}'),
    '[{\"bindings\":{\"i\":0,\"x\":{\"0\":10}},\"expressions\":[{\"text\":\"x := {i: input.a[i]}\",\"value\":true}]},'
    + '{\"bindings\":{\"i\":1,\"x\":{\"1\":20}},\"expressions\":[{\"text\":\"x := {i: input.a[i]}\",\"value\":true}]}]');
  assert.equal(run('x := {i, input.a[i]}'),
    '[{\"bindings\":{\"i\":0,\"x\":[0,10]},\"expressions\":[{\"text\":\"x := {i, input.a[i]}\",\"value\":true}]},'
    + '{\"bindings\":{\"i\":1,\"x\":[1,20]},\"expressions\":[{\"text\":\"x := {i, input.a[i]}\",\"value\":true}]}]');
});
