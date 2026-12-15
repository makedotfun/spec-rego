// L056-affixes: startswith, endswith, strings.any_prefix_match, strings.any_suffix_match (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's: Go's strings.HasPrefix / strings.HasSuffix, generalised
// over a string, array of strings or set of strings on either side.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('startswith and endswith are plain prefix and suffix tests', () => {
  assert.equal(value('startswith("abcdefgh", "abcd")'), true);
  assert.equal(value('startswith("abcdefgh", "bcd")'), false);
  assert.equal(value('startswith("abcdefgh", "abcdefgh")'), true);
  assert.equal(value('startswith("abcdefgh", "abcdefghi")'), false);
  assert.equal(value('endswith("abcdefgh", "efgh")'), true);
  assert.equal(value('endswith("abcdefgh", "efg")'), false);
  assert.equal(value('endswith("abcdefgh", "abcdefgh")'), true);
  assert.equal(value('startswith("AbC", "ab")'), false);
  assert.equal(value('endswith("AbC", "bc")'), false);
});

test('the empty prefix and suffix match everything, the empty string included', () => {
  assert.equal(value('startswith("abc", "")'), true);
  assert.equal(value('endswith("abc", "")'), true);
  assert.equal(value('startswith("", "")'), true);
  assert.equal(value('endswith("", "")'), true);
  assert.equal(value('startswith("", "a")'), false);
  assert.equal(value('endswith("", "a")'), false);
});

test('any_prefix_match and any_suffix_match over arrays, sets and lone strings', () => {
  assert.equal(value('strings.any_prefix_match(["a/b/c", "e/f/g"], ["d/", "a/"])'), true);
  assert.equal(value('strings.any_prefix_match(["a/b/c", "e/f/g"], ["d/", "z/"])'), false);
  assert.equal(value('strings.any_suffix_match(["a/b/c", "e/f/g"], ["/d", "/g"])'), true);
  assert.equal(value('strings.any_suffix_match(["a/b/c", "e/f/g"], ["/d", "/z"])'), false);
  assert.equal(value('strings.any_prefix_match({"a/b/c", "e/f/g"}, {"d/", "e/"})'), true);
  assert.equal(value('strings.any_suffix_match({"a/b/c"}, {"/d", "/c"})'), true);
  assert.equal(value('strings.any_prefix_match("a/b/c", ["d/", "a/"])'), true);
  assert.equal(value('strings.any_prefix_match(["a/b/c"], "a/")'), true);
  assert.equal(value('strings.any_suffix_match("a/b/c", "/c")'), true);
  assert.equal(value('strings.any_prefix_match("a/b/c", "b/")'), false);
});

test('empty collections match nothing; an empty affix matches any string', () => {
  assert.equal(value('strings.any_prefix_match([], ["a/"])'), false);
  assert.equal(value('strings.any_prefix_match(["a/b/c"], [])'), false);
  assert.equal(value('strings.any_prefix_match([], [])'), false);
  assert.equal(value('strings.any_suffix_match(set(), {"/c"})'), false);
  assert.equal(value('strings.any_prefix_match(["a/b/c", ""], ["z/", ""])'), true);
  assert.equal(value('strings.any_suffix_match([""], [""])'), true);
  assert.equal(value('strings.any_prefix_match([""], ["z/"])'), false);
  assert.equal(value('strings.any_prefix_match("", "")'), true);
});

test('operand type errors, in OPA words, strict and not', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  const q = 'x := strings.any_prefix_match(input.strings, input.prefixes)';
  assert.throws(
    strict(q, '{"strings":[1,2,3],"prefixes":["f/","d/"]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_prefix_match: operand 1 must be array of strings but got array containing number',
  );
  assert.throws(
    strict(q, '{"strings":1,"prefixes":["f/","d/"]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_prefix_match: operand 1 must be one of {string, set, array} but got number',
  );
  assert.throws(
    strict(q, '{"strings":["a/b/c"],"prefixes":[1,2]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_prefix_match: operand 2 must be array of strings but got array containing number',
  );
  assert.throws(
    strict(q, '{"strings":["a/b/c"],"prefixes":1}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_prefix_match: operand 2 must be one of {string, set, array} but got number',
  );
  // A bad element after an already-matching pair is still an error: operands are validated whole.
  assert.throws(
    strict(q, '{"strings":"a/b/c","prefixes":["a/",1]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_prefix_match: operand 2 must be array of strings but got array containing number',
  );
  assert.throws(
    strict('x := strings.any_suffix_match(input.strings, input.suffixes)', '{"strings":"a/b/c","suffixes":["/c",true]}'),
    (e) => e.code === 'eval_type_error'
      && e.message === 'strings.any_suffix_match: operand 2 must be array of strings but got array containing boolean',
  );
  assert.throws(
    strict('x := startswith("abc", input.b)', '{"b":1}'),
    (e) => e.code === 'eval_type_error' && e.message === 'startswith: operand 2 must be string but got number',
  );
  assert.throws(
    strict('x := endswith(input.a, "c")', '{"a":1}'),
    (e) => e.code === 'eval_type_error' && e.message === 'endswith: operand 1 must be string but got number',
  );
  assert.deepEqual(JSON.parse(rego({ query: q, input: '{"strings":1,"prefixes":["a/"]}' })), []);
  assert.deepEqual(JSON.parse(rego({ query: q, input: '{"strings":"a/b/c","prefixes":["a/",1]}' })), []);
});
