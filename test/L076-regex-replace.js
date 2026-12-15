// L076-regex-replace: regex.replace(string, pattern, replacement), Go ReplaceAllString with $
// expansion. Expected outcomes are OPA v1.23.0's / Go's: $1, ${1}, $name, ${name}, $$, longest-name
// rule, unknown groups empty, empty matches between characters.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { strict, input } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', strict, input })).map((row) => row.bindings.x);
};
const replace = (s, pattern, repl) =>
  run(`regex.replace(${JSON.stringify(s)}, ${JSON.stringify(pattern)}, ${JSON.stringify(repl)})`);
const fails = (expr, code, message, input) => {
  assert.throws(() => run(expr, { strict: true, input }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};

test('plain and anchored replacement', () => {
  assert.deepEqual(replace('-wy-wxxy-', 'w(x*)y', '0'), ['-0-0-']);
  assert.deepEqual(replace('foo', '^[a-z]', 'F'), ['Foo']);
  assert.deepEqual(replace('foo', '^[a-z]$', 'F'), ['foo']);
  assert.deepEqual(replace('foo', '^[a-z]+$', 'M'), ['M']);
  assert.deepEqual(replace('foo', '[a-z]$', 'F'), ['foF']);
  assert.deepEqual(replace('foo bar', '[a-z]', '_'), ['___ ___']);
  assert.deepEqual(replace('foo barx', '[a-z]{3}', '_'), ['_ _x']);
  assert.deepEqual(replace('foo barx', '[a-z]{2}', '_'), ['_o __']);
  assert.deepEqual(replace('aaa', 'aa', 'b'), ['ba']);
  assert.deepEqual(replace('', 'a', 'b'), ['']);
  assert.deepEqual(replace('abc', '', '-'), ['-a-b-c-']);
  assert.deepEqual(replace('abc', 'x*', '-'), ['-a-b-c-']);
  assert.deepEqual(replace('aab', 'a*', '-'), ['-b-']);
});

test('$ expansion', () => {
  assert.deepEqual(replace('foo', '(foo)', '$1$1'), ['foofoo']);
  assert.deepEqual(replace('foo', '(f)(o+)', '$2$1'), ['oof']);
  assert.deepEqual(replace('foo', '(foo)', '${1}bar'), ['foobar']);
  assert.deepEqual(replace('foo', '(foo)', '$1bar'), ['']);
  assert.deepEqual(replace('foo', '(?P<word>foo)', '$word-$word'), ['foo-foo']);
  assert.deepEqual(replace('foo', '(?<word>foo)', '${word}!'), ['foo!']);
  assert.deepEqual(replace('foo', 'foo', '$$1'), ['$1']);
  assert.deepEqual(replace('foo', 'foo', '$0'), ['foo']);
  assert.deepEqual(replace('foo', '(foo)', '$2'), ['']);
  assert.deepEqual(replace('foo', '(foo)', '$nope'), ['']);
  assert.deepEqual(replace('ab', '(a)|(b)', '[$1][$2]'), ['[a][][][b]']);
  assert.deepEqual(replace('foo', 'foo', 'cost $'), ['cost $']);
  assert.deepEqual(replace('foo', 'foo', '$-x'), ['$-x']);
});

test('RE2 features', () => {
  assert.deepEqual(replace('AbC', '(?i)[a-z]', '_'), ['___']);
  assert.deepEqual(replace('a1 b2', '[[:digit:]]', '#'), ['a# b#']);
  assert.deepEqual(replace('hello world', '\\b\\w', 'X'), ['Xello Xorld']);
  assert.deepEqual(replace('a\nb', '(?m)^', '> '), ['> a\n> b']);
  assert.deepEqual(replace('aaab', 'a+?', 'X'), ['XXXb']);
  assert.deepEqual(replace('aaab', '(?U)a+', 'X'), ['XXXb']);
  assert.deepEqual(replace('a.c', '\\Q.\\E', '_'), ['a_c']);
});

test('errors', () => {
  assert.deepEqual(replace('foo', '[', '$1'), []);
  fails('regex.replace("foo", "[", "$1")', 'eval_builtin_error',
    'regex.replace: error parsing regexp: missing closing ]: `[`');
  fails('regex.replace(input, "a", "b")', 'eval_type_error',
    'regex.replace: operand 1 must be string but got number', '1');
  fails('regex.replace("foo", input, "b")', 'eval_type_error',
    'regex.replace: operand 2 must be string but got number', '1');
  fails('regex.replace("foo", "a", input)', 'eval_type_error',
    'regex.replace: operand 3 must be string but got number', '1');
});
