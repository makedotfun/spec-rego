// L043-count: count over arrays, objects, sets and strings (code points) (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, strict = false, input) =>
  JSON.parse(rego({ query, strict, input })).map((row) => row.bindings?.x);

test('count over arrays, objects and sets', () => {
  assert.deepEqual(bound('x := count([1, 2, 3, 4])'), [4]);
  assert.deepEqual(bound('x := count([])'), [0]);
  assert.deepEqual(bound('x := count({"a": 1, "b": 2})'), [2]);
  assert.deepEqual(bound('x := count({})'), [0]);
  assert.deepEqual(bound('x := count({1, 2, 3, 4})'), [4]);
  assert.deepEqual(bound('x := count(set())'), [0]);
  assert.deepEqual(bound('x := count({[1]: "a", [2]: "b"})'), [2]);
});

test('count over strings counts code points, not UTF-16 units', () => {
  assert.deepEqual(bound('x := count("hello")'), [5]);
  assert.deepEqual(bound('x := count("")'), [0]);
  assert.deepEqual(bound('x := count("héllo")'), [5]);
  assert.deepEqual(bound('x := count("a😀b")'), [3]);
  assert.deepEqual(bound('x := count("🇯🇵")'), [2]);
});

test('count refuses other operands; strict throws, otherwise undefined', () => {
  assert.deepEqual(bound('x := count(input)', false, 'null'), []);
  assert.deepEqual(bound('x := count(input)', false, '42'), []);
  assert.deepEqual(bound('x := count(input)', false, 'true'), []);
  assert.throws(
    () => rego({ query: 'x := count(input)', strict: true, input: 'null' }),
    /operand 1 must be one of \{array, object, set, string\} but got null/,
  );
  assert.throws(
    () => rego({ query: 'x := count(input)', strict: true, input: '1.5' }),
    /operand 1 must be one of \{array, object, set, string\} but got number/,
  );
});
