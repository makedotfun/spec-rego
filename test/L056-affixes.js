// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalX = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;

test('startswith and endswith match prefixes and suffixes', () => {
  assert.equal(evalX('x := startswith("abcdef", "abc")'), true);
  assert.equal(evalX('x := startswith("abcdef", "xyz")'), false);
  assert.equal(evalX('x := endswith("abcdef", "def")'), true);
  assert.equal(evalX('x := endswith("abcdef", "abc")'), false);
});

test('strings.any_prefix_match and any_suffix_match validate all elements before returning', () => {
  assert.equal(evalX('x := strings.any_prefix_match(["foo", "bar"], {"ba", "zz"})'), true);
  assert.equal(evalX('x := strings.any_suffix_match("hello.json", [".yaml", ".json"])'), true);
  assert.equal(evalX('x := strings.any_prefix_match("abc", [])'), false);
  assert.throws(
    () => rego({ query: 'x := strings.any_prefix_match("abc", input.b)', input: '{"b":["a", 1]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'strings.any_prefix_match: operand 2 must be array of strings but got array containing number',
  );
  assert.throws(
    () => rego({ query: 'x := strings.any_suffix_match("abc", input.b)', input: '{"b":["c", 1]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'strings.any_suffix_match: operand 2 must be array of strings but got array containing number',
  );
});
