// L059-search: contains, indexof, indexof_n, strings.count (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: Go's strings.Contains and strings.Count, and code point indices for indexof / indexof_n.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('contains is a plain substring test; the empty search string is contained everywhere', () => {
  assert.equal(value('contains("fireplace", "repl")'), true);
  assert.equal(value('contains("abcdefgh", "defg")'), true);
  assert.equal(value('contains("abcdefgh", "ac")'), false);
  assert.equal(value('contains("abc", "abc")'), true);
  assert.equal(value('contains("abc", "abcd")'), false);
  assert.equal(value('contains("abc", "")'), true);
  assert.equal(value('contains("", "")'), true);
  assert.equal(value('contains("", "a")'), false);
  assert.equal(value('contains("AbC", "B")'), false);
});

test('indexof is the first occurrence code point index, or -1', () => {
  assert.equal(value('indexof("abcdefgh", "cde")'), 2);
  assert.equal(value('indexof("abcabcabcdefgh", "cde")'), 8);
  assert.equal(value('indexof("abcdefgh", "xyz")'), -1);
  assert.equal(value('indexof("abc", "abc")'), 0);
  assert.equal(value('indexof("", "a")'), -1);
  assert.equal(value('indexof("μx", "x")'), 1);
  assert.equal(value('indexof("μ", "μμ")'), -1);
  assert.equal(value('indexof("skön var våren", "vår")'), 9);
  assert.equal(value('indexof("🍧🍨🧁🍰🍮", "🍮")'), 4);
  assert.equal(value('indexof("🍧🍨🧁🍰🍮", "🍧🍨🧁🍰🍮")'), 0);
});

test('indexof_n lists every non-overlapping occurrence, in code points', () => {
  assert.deepEqual(value('indexof_n("dogcat", "cat")'), [3]);
  assert.deepEqual(value('indexof_n("dogcatdogcat", "cat")'), [3, 9]);
  assert.deepEqual(value('indexof_n("dogcat", "rabbit")'), []);
  assert.deepEqual(value('indexof_n("😇😀😇😀😇😀", "😀")'), [1, 3, 5]);
  assert.deepEqual(value('indexof_n("😇😀😇😀😇😀", "😂")'), []);
  assert.deepEqual(value('indexof_n("11111", "11")'), [0, 2]);
  assert.deepEqual(value('indexof_n("aaaa", "aa")'), [0, 2]);
  assert.deepEqual(value('indexof_n("", "a")'), []);
});

test('strings.count counts non-overlapping occurrences; empty search counts code points plus one', () => {
  assert.equal(value('strings.count("cheese", "e")'), 3);
  assert.equal(value('strings.count("hello hello hello world", "hello")'), 3);
  assert.equal(value('strings.count("dummy", "x")'), 0);
  assert.equal(value('strings.count("dummy", "")'), 6);
  assert.equal(value('strings.count("", "")'), 1);
  assert.equal(value('strings.count("", "x")'), 0);
  assert.equal(value('strings.count("11111", "11")'), 2);
  assert.equal(value('strings.count("11111", "11111")'), 1);
  assert.equal(value('strings.count("😀😀😀", "")'), 4);
  assert.equal(value('strings.count("😀😀😀", "😀")'), 3);
});

test('an empty search string is a builtin error for indexof and indexof_n, strict and not', () => {
  const strict = (query) => () => rego({ query, strict: true });
  assert.throws(
    strict('x := indexof("abc", "")'),
    (e) => e.code === 'eval_builtin_error' && e.message === 'indexof: empty search character',
  );
  assert.throws(
    strict('x := indexof("", "")'),
    (e) => e.code === 'eval_builtin_error' && e.message === 'indexof: empty search character',
  );
  assert.throws(
    strict('x := indexof_n("abc", "")'),
    (e) => e.code === 'eval_builtin_error' && e.message === 'indexof_n: empty search character',
  );
  assert.throws(
    strict('x := indexof_n("", "")'),
    (e) => e.code === 'eval_builtin_error' && e.message === 'indexof_n: empty search character',
  );
  assert.deepEqual(JSON.parse(rego({ query: 'x := indexof("abc", "")' })), []);
});

test('operand type errors, in OPA words, strict and not', () => {
  const strict = (query, input) => () => rego({ query, input, strict: true });
  assert.throws(
    strict('x := contains(input.a, "a")', '{"a":1}'),
    (e) => e.code === 'eval_type_error' && e.message === 'contains: operand 1 must be string but got number',
  );
  assert.throws(
    strict('x := indexof("abc", input.b)', '{"b":true}'),
    (e) => e.code === 'eval_type_error' && e.message === 'indexof: operand 2 must be string but got boolean',
  );
  assert.throws(
    strict('x := strings.count("abc", input.b)', '{"b":[1]}'),
    (e) => e.code === 'eval_type_error' && e.message === 'strings.count: operand 2 must be string but got array',
  );
  assert.deepEqual(JSON.parse(rego({ query: 'x := contains(input.a, "a")', input: '{"a":1}' })), []);
});
