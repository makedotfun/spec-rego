// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's: each any_*_match operand is a string or an array or set of
// strings, checked whole before matching, so a bad element errors even after a match.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('startswith and endswith, empty affix included', () => {
  assert.deepEqual(bound('x := startswith("abcdefgh", "abcd")'), [true]);
  assert.deepEqual(bound('x := startswith("abcdefgh", "bcd")'), [false]);
  assert.deepEqual(bound('x := endswith("abcdefgh", "fgh")'), [true]);
  assert.deepEqual(bound('x := endswith("abcdefgh", "fg")'), [false]);
  assert.deepEqual(bound('x := startswith("abc", "")'), [true]);
  assert.deepEqual(bound('x := endswith("", "")'), [true]);
  assert.deepEqual(bound('x := startswith("", "a")'), [false]);
});

test('any_prefix_match over strings, arrays and sets', () => {
  assert.deepEqual(bound('x := strings.any_prefix_match(["a/b/c", "e/f/g"], ["d/", "a/"])'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match(["a/b/c", "e/f/g"], ["f/", "d/"])'), [false]);
  assert.deepEqual(bound('x := strings.any_prefix_match("a/b/c", {"d/", "a/"})'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match({"a/b/c"}, "a/")'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match([], ["a/"])'), [false]);
  assert.deepEqual(bound('x := strings.any_prefix_match(["a/b/c"], [])'), [false]);
  assert.deepEqual(bound('x := strings.any_prefix_match(["a/b/c"], ["z/", ""])'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match([""], [""])'), [true]);
  assert.deepEqual(bound('x := strings.any_prefix_match([""], ["z/"])'), [false]);
});

test('any_suffix_match over strings, arrays and sets', () => {
  assert.deepEqual(bound('x := strings.any_suffix_match(["a/b/c", "e/f/g"], ["/c", "/a"])'), [true]);
  assert.deepEqual(bound('x := strings.any_suffix_match(["a/b/c", "e/f/g"], ["/f", "/a"])'), [false]);
  assert.deepEqual(bound('x := strings.any_suffix_match("a/b/c", {"/d", "/c"})'), [true]);
  assert.deepEqual(bound('x := strings.any_suffix_match({"a/b/c"}, "/c")'), [true]);
  assert.deepEqual(bound('x := strings.any_suffix_match([], ["/c"])'), [false]);
  assert.deepEqual(bound('x := strings.any_suffix_match(["a/b/c"], [])'), [false]);
  assert.deepEqual(bound('x := strings.any_suffix_match(["a/b/c"], ["/z", ""])'), [true]);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := startswith(input.n, "a")', '{"n":5}', 'startswith: operand 1 must be string but got number'],
    ['x := endswith("a", input.n)', '{"n":5}', 'endswith: operand 2 must be string but got number'],
    ['x := strings.any_prefix_match(input.a, ["a/"])', '{"a":1}',
      'strings.any_prefix_match: operand 1 must be one of {string, set, array} but got number'],
    ['x := strings.any_prefix_match(["a/b"], input.a)', '{"a":1}',
      'strings.any_prefix_match: operand 2 must be one of {string, set, array} but got number'],
    ['x := strings.any_prefix_match(input.a, ["a/"])', '{"a":[1,2]}',
      'strings.any_prefix_match: operand 1 must be array of strings but got array containing number'],
    ['x := strings.any_suffix_match(["a/b"], input.a)', '{"a":[1,2]}',
      'strings.any_suffix_match: operand 2 must be array of strings but got array containing number'],
    // A bad element after a matching one still errors: both operands are checked whole first.
    ['x := strings.any_prefix_match("a/b/c", input.a)', '{"a":["a/",1]}',
      'strings.any_prefix_match: operand 2 must be array of strings but got array containing number'],
    ['x := strings.any_suffix_match("a/b/c", input.a)', '{"a":["/c",1]}',
      'strings.any_suffix_match: operand 2 must be array of strings but got array containing number'],
  ];
  for (const [query, input, message] of cases) {
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
