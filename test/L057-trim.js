// L057-trim: trim, trim_left, trim_right, trim_prefix, trim_suffix, trim_space (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's (Go's strings.Trim* over runes; TrimSpace cuts unicode.IsSpace).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

/** The bindings of the query's one row, or undefined when it has no rows. */
function one(query, extra = {}) {
  const rows = JSON.parse(run(query, extra));
  return rows.length === 1 ? rows[0].bindings : undefined;
}

function builtinError(query, code, message, input) {
  assert.throws(() => rego({ query, strict: true, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

function compileError(query, message) {
  assert.throws(() => rego({ query }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_type_error', message]);
    return true;
  });
}

test('trim cuts a rune cutset from both ends', () => {
  assert.equal(one('x := trim("  hello  ", " ")').x, 'hello');
  assert.equal(one('x := trim("xxhelloxx", "x")').x, 'hello');
  assert.equal(one('x := trim("aabaa", "a")').x, 'b');
  assert.equal(one('x := trim("abc", "")').x, 'abc');
  assert.equal(one('x := trim("", "x")').x, '');
  assert.equal(one('x := trim("aaa", "a")').x, '');
  assert.equal(one('x := trim("how do you do?", "h o")').x, 'w do you do?');
  assert.equal(one('x := trim("hello", "h o")').x, 'ell');
});

test('trim works rune by rune, not by UTF-16 unit', () => {
  assert.equal(one('x := trim("ééhelloéé", "é")').x, 'hello');
  assert.equal(one('x := trim("😀x😀", "😀")').x, 'x');
  assert.equal(one('x := trim("😀😀", "😀")').x, '');
});

test('trim_left and trim_right cut one end only', () => {
  assert.equal(one('x := trim_left("xxhelloxx", "x")').x, 'helloxx');
  assert.equal(one('x := trim_right("xxhelloxx", "x")').x, 'xxhello');
  assert.equal(one('x := trim_left("aabaa", "a")').x, 'baa');
  assert.equal(one('x := trim_right("aabaa", "a")').x, 'aab');
});

test('trim_prefix and trim_suffix cut only a whole affix', () => {
  assert.equal(one('x := trim_prefix("foobar", "foo")').x, 'bar');
  assert.equal(one('x := trim_prefix("foobar", "baz")').x, 'foobar');
  assert.equal(one('x := trim_prefix("foo", "foobar")').x, 'foo');
  assert.equal(one('x := trim_prefix("", "")').x, '');
  assert.equal(one('x := trim_prefix("abc", "")').x, 'abc');
  assert.equal(one('x := trim_suffix("foobar", "bar")').x, 'foo');
  assert.equal(one('x := trim_suffix("foobar", "baz")').x, 'foobar');
  assert.equal(one('x := trim_suffix("foo", "foobar")').x, 'foo');
  assert.equal(one('x := trim_suffix("", "")').x, '');
});

test('trim_space cuts Go unicode.IsSpace, not JavaScript trim', () => {
  assert.equal(one('x := trim_space("\\t\\n hello \\r\\n")').x, 'hello');
  assert.equal(one('x := trim_space("hello")').x, 'hello');
  assert.equal(one('x := trim_space("")').x, '');
  assert.equal(one('x := trim_space(" hello ")').x, 'hello');
  assert.equal(one('x := trim_space(" hello ")').x, 'hello');
  assert.equal(one('x := trim_space("　hello　")').x, 'hello');
  assert.equal(one('x := trim_space("﻿hello﻿")').x, '﻿hello﻿');
});

test('a scalar literal of the wrong type is a compile error, in OPA words', () => {
  compileError('x := trim(1, "x")', 'trim: invalid argument(s)');
  compileError('x := trim("x", 2)', 'trim: invalid argument(s)');
  compileError('x := trim_left(true, "x")', 'trim_left: invalid argument(s)');
  compileError('x := trim_right("x", null)', 'trim_right: invalid argument(s)');
});

test('a wrong operand type at run time is eval_type_error, in OPA words', () => {
  const input = '{"n":1,"b":true,"o":{"a":1},"a":[1],"nil":null}';
  builtinError('x := trim(input.n, "x")', 'eval_type_error', 'trim: operand 1 must be string but got number', input);
  builtinError('x := trim("x", input.n)', 'eval_type_error', 'trim: operand 2 must be string but got number', input);
  builtinError('x := trim_left(input.b, "x")', 'eval_type_error', 'trim_left: operand 1 must be string but got boolean', input);
  builtinError('x := trim_right("x", input.nil)', 'eval_type_error', 'trim_right: operand 2 must be string but got null', input);
  builtinError('x := trim_prefix(input.o, "x")', 'eval_type_error', 'trim_prefix: operand 1 must be string but got object', input);
  builtinError('x := trim_suffix("x", input.a)', 'eval_type_error', 'trim_suffix: operand 2 must be string but got array', input);
  builtinError('x := trim_space(input.n)', 'eval_type_error', 'trim_space: operand 1 must be string but got number', input);
  builtinError('x := trim_prefix({}, "x")', 'eval_type_error', 'trim_prefix: operand 1 must be string but got object');
  builtinError('x := trim_suffix("x", [1])', 'eval_type_error', 'trim_suffix: operand 2 must be string but got array');
  builtinError('x := trim_space({1})', 'eval_type_error', 'trim_space: operand 1 must be string but got set');
});

test('not strict, a failed call is undefined rather than an error', () => {
  const input = '{"n":1}';
  assert.equal(run('x := trim(input.n, "x")', { input }), '[]');
  assert.equal(run('x := trim_space(input.n)', { input }), '[]');
});

test('trim inside a complete rule', () => {
  const modules = ['package test\n\np := trim("  hi  ", " ")'];
  assert.equal(one('data.test.p = x', { modules }).x, 'hi');
});
