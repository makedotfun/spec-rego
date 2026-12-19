// L055-concat-split: concat, split, strings.split_n. Its row is in DESIGN.md "Leaves". Expected
// outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) =>
  JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const failure = (query, opts = {}) => {
  try {
    rego({ query, strict: true, ...opts });
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
  return 'no error';
};
const data = (x) => JSON.stringify({ x });

test('concat joins arrays in order and sets in sorted order', () => {
  assert.deepEqual(bound('x := concat("/", ["", "foo", "bar"])'), ['/foo/bar']);
  assert.deepEqual(bound('x := concat(",", {"b", "a", "10", "2"})'), ['10,2,a,b']);
  assert.deepEqual(bound('x := concat(",", [])'), ['']);
  assert.deepEqual(bound('x := concat(",", set())'), ['']);
  assert.deepEqual(bound('x := concat("", ["a", "b"])'), ['ab']);
});

test('split cuts at every delimiter, non-overlapping, empties kept', () => {
  assert.deepEqual(bound('x := split("foo.bar.baz", ".")'), [['foo', 'bar', 'baz']]);
  assert.deepEqual(bound('x := split("aaaa", "aa")'), [['', '', '']]);
  assert.deepEqual(bound('x := split("aaa", "aa")'), [['', 'a']]);
  assert.deepEqual(bound('x := split("a.b.", ".")'), [['a', 'b', '']]);
  assert.deepEqual(bound('x := split(".a", ".")'), [['', 'a']]);
  assert.deepEqual(bound('x := split("", ".")'), [['']]);
  assert.deepEqual(bound('x := split("", "")'), [[]]);
  assert.deepEqual(bound('x := split("abc", "abc")'), [['', '']]);
});

test('split with an empty delimiter cuts by code point, never inside one', () => {
  assert.deepEqual(bound('x := split(data.x, "")', { data: data('a\u{1f600}e\u0301\u{1d6fe}') }), [
    ['a', '\u{1f600}', 'e', '\u0301', '\u{1d6fe}'],
  ]);
  assert.deepEqual(
    bound('x := split(data.x, data.y)', {
      data: JSON.stringify({ x: 'a\u{1f600}b\u{1f600}c', y: '\u{1f600}' }),
    }),
    [['a', 'b', 'c']],
  );
});

test('strings.split_n keeps the first n parts, or the last |n|', () => {
  assert.deepEqual(bound('x := strings.split_n("a.b.c.d", ".", 2)'), [['a', 'b']]);
  assert.deepEqual(bound('x := strings.split_n("a.b.c.d", ".", -2)'), [['c', 'd']]);
  assert.deepEqual(bound('x := strings.split_n("a.b.c.d", ".", 0)'), [[]]);
  assert.deepEqual(bound('x := strings.split_n("a.b", ".", 99999999999999999999)'), [['a', 'b']]);
  assert.deepEqual(bound('x := strings.split_n("a.b", ".", -99999999999999999999)'), [['a', 'b']]);
  assert.deepEqual(bound('x := strings.split_n("a.b.c", ".", 2.0)'), [['a', 'b']]);
  assert.deepEqual(bound('x := strings.split_n("abc", "", -2)'), [['b', 'c']]);
  assert.deepEqual(bound('x := strings.split_n("", "", 2)'), [[]]);
});

test('operand type errors are OPA errors, undefined when not strict', () => {
  assert.equal(
    failure('x := concat(",", data.x)', { data: data(['a', 1]) }),
    'eval_type_error: concat: operand 2 must be array of strings but got array containing number',
  );
  assert.equal(
    failure('x := concat(",", data.x)', { data: data('ab') }),
    'eval_type_error: concat: operand 2 must be one of {array, set} but got string',
  );
  assert.equal(
    failure('x := concat(data.x, ["a"])', { data: data(1) }),
    'eval_type_error: concat: operand 1 must be string but got number',
  );
  assert.equal(
    failure('x := split(data.x, ".")', { data: data(1) }),
    'eval_type_error: split: operand 1 must be string but got number',
  );
  assert.equal(
    failure('x := strings.split_n("a.b.c", ".", 1.5)'),
    'eval_type_error: strings.split_n: operand 3 must be integer number but got floating-point number',
  );
  assert.equal(
    failure('x := strings.split_n("a.b", ".", data.x)', { data: data('2') }),
    'eval_type_error: strings.split_n: operand 3 must be number but got string',
  );
  assert.deepEqual(bound('x := split(data.x, ".")', { data: data(1) }), []);
});
