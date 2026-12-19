// L060-replace-substring: replace, strings.replace_n, substring. Expected values are OPA v1.23.0's,
// including its byte-level replacement: an empty search string matches before every byte, so a multi-byte
// character split by the insertion reads back as one U+FFFD per byte.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;
const call = (expr, input) => valueOf(`x := ${expr}`, { input: JSON.stringify(input) });

test('replace: non-overlapping matches, empty search, multi-byte text', () => {
  assert.equal(call('replace(input.s, input.a, input.b)', { s: 'aaa', a: 'aa', b: 'b' }), 'ba');
  assert.equal(call('replace(input.s, input.a, input.b)', { s: 'abc', a: '', b: '-' }), '-a-b-c-');
  assert.equal(call('replace(input.s, input.a, input.b)', { s: '', a: '', b: '-' }), '-');
  assert.equal(call('replace(input.s, input.a, input.b)', { s: 'héllo', a: 'é', b: 'e' }), 'hello');
  assert.equal(call('replace(input.s, input.a, input.b)', { s: 'é', a: '', b: '-' }), '-\ufffd-\ufffd-');
  assert.equal(call('replace(input.s, input.a, input.b)', { s: 'a/b/c', a: '/', b: '_' }), 'a_b_c');
});

test('strings.replace_n: patterns in key order, output not re-scanned', () => {
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { f: 'x', foo: 'xxx' }, s: 'foobar' }), 'xoobar');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { ab: 'X', a: 'Y' }, s: 'ababa' }), 'YbYbY');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { aa: 'b', aaa: 'c' }, s: 'aaaaa' }), 'bba');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { a: 'b', b: 'c' }, s: 'aab' }), 'bbc');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: {}, s: 'abc' }), 'abc');
});

test('strings.replace_n: an empty pattern inserts at every byte position', () => {
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { '': 'X', a: 'Y' }, s: 'aba' }), 'XYXbXYX');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { '': '-', 'é': 'e' }, s: 'aéb' }), '-a-e-b-');
  assert.equal(call('strings.replace_n(input.p, input.s)', { p: { '': '-' }, s: 'é' }), '-\ufffd-\ufffd-');
});

test('substring: code points, remainder, past the end', () => {
  assert.equal(call('substring(input.s, input.a, input.b)', { s: 'abcdef', a: 2, b: 3 }), 'cde');
  assert.equal(call('substring(input.s, input.a, input.b)', { s: 'abcdef', a: 2, b: -1 }), 'cdef');
  assert.equal(call('substring(input.s, input.a, input.b)', { s: 'abcdef', a: 2, b: -100 }), 'cdef');
  assert.equal(call('substring(input.s, input.a, input.b)', { s: 'abcdef', a: 99, b: 3 }), '');
  assert.equal(call('substring(input.s, input.a, input.b)', { s: 'a\u{1f600}b', a: 1, b: 1 }), '\u{1f600}');
  assert.equal(valueOf('x := substring("abcdef", 1.0, 2)'), 'bc');
});

test('substring: negative offset and floating-point operands', () => {
  const strict = (query) => () => rego({ query, strict: true });
  assert.throws(strict('x := substring("abcdef", -1, 2)'), (err) => err.code === 'eval_builtin_error'
    && err.message === 'substring: negative offset');
  assert.throws(strict('x := substring("abcdef", 1.5, 2)'), (err) => err.code === 'eval_type_error'
    && err.message === 'substring: operand 2 must be integer number but got floating-point number');
  assert.throws(strict('x := substring("abcdef", 1e1, 2)'), (err) => err.code === 'eval_type_error'
    && err.message === 'substring: operand 2 must be integer number but got floating-point number');
  assert.throws(strict('x := substring("abcdef", 1, 9223372036854775808)'), (err) => err.code === 'eval_type_error'
    && err.message === 'substring: operand 3 must be integer number but got floating-point number');
});

test('operand type errors from input, strict and not', () => {
  assert.equal(rego({ query: 'x := replace(input.s, input.a, "y")', input: '{"s":"abc","a":1}' }), '[]');
  assert.throws(
    () => rego({ query: 'x := replace(input.s, input.a, "y")', input: '{"s":"abc","a":1}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'replace: operand 2 must be string but got number',
  );
  assert.throws(
    () => rego({ query: 'x := strings.replace_n(input.p, "abc")', input: '{"p":{"a":1}}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'strings.replace_n: operand 1 non-string value found in pattern object',
  );
  assert.throws(
    () => rego({ query: 'x := strings.replace_n(input.p, "abc")', input: '{"p":[1]}', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'strings.replace_n: operand 1 must be object but got array',
  );
});
