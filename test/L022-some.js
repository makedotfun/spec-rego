// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const failure = (query, extra = {}) => {
  try {
    rego({ query, ...extra });
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return 'no error';
};

test('one name, and several in one declaration', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y, z; x = 1; y = 2; z = 3'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some i; input[i] == "b"', { input: '["a", "b", "b"]' }),
    ['{"i":1}', '{"i":2}']);
});

test('a variable written before the ref that iterates it', () => {
  const input = '[2, 1, 0]';
  assert.deepEqual(bindings('some foo; foo == input[foo]', { input }), ['{"foo":1}']);
  assert.deepEqual(bindings('some foo; foo == input[foo]', { input: '["foo"]' }), []);
  assert.deepEqual(bindings('some x; x < input[x]', { input }), ['{"x":0}']);
  assert.deepEqual(bindings('some x; x != input[x]', { input }), ['{"x":0}', '{"x":2}']);
  assert.deepEqual(bindings('some x; [x] == [input[x]]', { input }), ['{"x":1}']);
  assert.deepEqual(bindings('some x; equal(x, input[x])', { input }), ['{"x":1}']);
});

test('scope: a rule, a function argument document, and a comprehension', () => {
  const modules = ['package t\nx := 9\np := x if { some x; x = 1 }\n'];
  assert.deepEqual(bindings('data.t.p = v', { modules }), ['{"v":1}']);
  const fn = ['package t\nf(a) := x if { some x; x == a[x] }\np := f([2, 1, 0])\n'];
  assert.deepEqual(bindings('data.t.p = v', { modules: fn }), ['{"v":1}']);
  assert.deepEqual(bindings('x := 9; y := [x | some x; x = 1]'), ['{"x":9,"y":[1]}']);
  assert.deepEqual(bindings('some x; x = 1; y := [x | some x; x = 2]'), ['{"x":1,"y":[2]}']);
});

test('the membership form still belongs to its own leaf', () => {
  assert.deepEqual(bindings('some x in [1, 2]; x == 2'), ['{"x":2}']);
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some k, 2 in {"a": 1, "b": 2}'), ['{"k":"b"}']);
  assert.deepEqual(bindings('some "a" in ["a", "b"]'), ['{}']);
});

test('declaration and safety errors', () => {
  assert.equal(failure('some x'), 'rego_compile_error: declared var x unused');
  assert.equal(failure('some x, x; x = 1'), 'rego_compile_error: var x declared above');
  assert.equal(failure('some x; some x; x = 1'), 'rego_compile_error: var x declared above');
  assert.equal(failure('x = 1; some x; x = 2'), 'rego_compile_error: var x referenced above');
  assert.equal(failure('some x; y := x'), 'rego_unsafe_var_error: var x is unsafe');
  const modules = ['package t\nf(x) := x if { some x; x = 1 }\np := f(2)\n'];
  assert.equal(failure('data.t.p', { modules }), 'rego_compile_error: arg x redeclared');
});

test('forms that are no declaration', () => {
  for (const query of ['some 1', 'some x,', 'some x.y; x = 1', 'some x == 1', 'some x, y, z in [1]']) {
    assert.match(failure(query), /^rego_parse_error:/, query);
  }
});
