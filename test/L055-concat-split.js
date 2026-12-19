// L055-concat-split: concat, split, strings.split_n (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: split is Go's strings.Split (empty pieces kept, empty delimiter cuts after every code point),
// strings.split_n keeps the first n pieces for positive n, the last |n| for negative n and none for 0, and
// a wrong operand is an eval_type_error that strict mode raises and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('concat joins an array or set of strings', () => {
  assert.deepEqual(bound('x := concat(",", ["a", "b", "c"])'), ['a,b,c']);
  assert.deepEqual(bound('x := concat(",", [])'), ['']);
  assert.deepEqual(bound('x := concat("-", {"b", "a"})'), ['a-b']);
});

test('split keeps empty pieces and cuts code points on an empty delimiter', () => {
  assert.deepEqual(bound('x := split("a,b,c", ",")'), [['a', 'b', 'c']]);
  assert.deepEqual(bound('x := split(",a,,b,", ",")'), [['', 'a', '', 'b', '']]);
  assert.deepEqual(bound('x := split("", ",")'), [['']]);
  assert.deepEqual(bound('x := split("abc", "")'), [['a', 'b', 'c']]);
  assert.deepEqual(bound('x := split("", "")'), [[]]);
});

test('strings.split_n keeps first, last or no pieces', () => {
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", 2)'), [['a', 'b']]);
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", 1)'), [['a']]);
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", 10)'), [['a', 'b', 'c', 'd']]);
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", -2)'), [['c', 'd']]);
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", 0)'), [[]]);
  assert.deepEqual(bound('x := strings.split_n("a,b,c,d", ",", 2.0)'), [['a', 'b']]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := concat(input.n, ["a"])', 'concat: operand 1 must be string but got number'],
    ['x := split(input.n, ",")', 'split: operand 1 must be string but got number'],
    ['x := strings.split_n("a,b", ",", input.f)',
      'strings.split_n: operand 3 must be integer number but got floating-point number'],
    ['x := strings.split_n("a,b,c", ",", 1e1)',
      'strings.split_n: operand 3 must be integer number but got floating-point number'],
    ['x := strings.split_n("a,b,c", ",", 2.0000000000000000000)',
      'strings.split_n: operand 3 must be integer number but got floating-point number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"n":5,"f":1.5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
