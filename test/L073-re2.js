// L073-re2: the RE2 engine, Go's regexp syntax and leftmost-first matching, regex.match and
// regex.is_valid (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, Go's regexp
// underneath: ASCII \d\s\w and \b, $ at the end of the text, no backreferences or lookahead.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRegex } from '../src/builtins/re2.js';
import { rego } from '../src/index.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const quoted = (s) => JSON.stringify(s);
const match = (pattern, s) => value(`regex.match(${quoted(pattern)}, ${quoted(s)})`);
const is = (pattern, s, expected) => assert.equal(match(pattern, s), expected, `${pattern} / ${s}`);
const fails = (expr, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('the examples', () => {
  assert.equal(value('regex.is_valid(input)', '10'), false);
  assert.equal(value('regex.is_valid(`++`)'), false);
  assert.equal(value('regex.is_valid(`.+`)'), true);
  is('^[a-z]+\\[[0-9]+\\]$', 'foo[1]', true);
  is('^$', '', true);
  is('', '', true);
  is('', 'x', true);
  is('^$', 'something', false);
  assert.deepEqual(JSON.parse(rego({ query: 'x := regex.match("$^[[[", "something")' })), []);
});

test('Go anchors, dot and word boundaries, not JavaScript\'s', () => {
  is('a$', 'a\n', false);
  is('(?m)a$', 'a\nb', true);
  is('(?m)^b', 'a\nb', true);
  is('^b', 'a\nb', false);
  is('a\\z', 'a\n', false);
  is('.', '\n', false);
  is('.', '\r', true);
  is('(?s).', '\n', true);
  is('\\bfoo\\b', 'a foo!', true);
  is('\\b\\w', ' é', false);
  is('\\w', 'é', false);
  is('\\d', '٥', false);
  is('\\s', '\v', false);
  is('\\S', '\v', true);
  is('[[:space:]]', '\v', true);
  is('[^a]', '\n', true);
});

test('flags i, m, s and U, scoped to their group', () => {
  is('(?i)abc', 'AbC', true);
  is('(?i:a)b', 'AB', false);
  is('a(?i)b(?-i)c', 'aBc', true);
  is('a(?i)b(?-i)c', 'aBC', false);
  is('(?i)[a-z]', 'K', true);
  is('(?i)[^a]', 'A', false);
  is('(?i)\\P{Lu}', 'a', false);
  is('(?i)\\p{ASCII}', 'ſ', true);
  is('(?i)σ', 'ς', true);
  assert.equal(compileRegex('(?U)a+').exec('aaa').text, 'a');
  assert.equal(compileRegex('(?U)a+?').exec('aaa').text, 'aaa');
  assert.equal(compileRegex('a+?').exec('aaa').text, 'a');
});

test('character classes: POSIX, Perl and Unicode', () => {
  is('[]a]', ']', true);
  is('[^]a]', ']', false);
  is('[a-]', '-', true);
  is('[[:alpha:]]', 'x', true);
  is('[[:^alpha:]]', 'x', false);
  is('[a[:digit:]]', '5', true);
  is('[\\d-z]', '-', true);
  is('[a\\D]', '5', false);
  is('\\pL', 'x', true);
  is('\\p{Greek}', 'α', true);
  is('\\p{^Greek}', 'a', true);
  is('\\p{old-italic}', '\u{10300}', true);
  is('\\p{Han}', '漢', true);
  is('\\p{Cased_Letter}', 'x', true);
  is('\\p{Any}', '\n', true);
  is('[^\\p{L}]', '5', true);
});

test('escapes and quoted literals', () => {
  is('\\x41', 'A', true);
  is('\\x{1F600}', '😀', true);
  is('\\101', 'A', true);
  is('\\Qa+b\\E', 'a+b', true);
  is('a\\_b', 'a_b', true);
  is('{abc}', '{abc}', true);
  is('a{01}', 'a{01}', true);
});

test('compileRegex: leftmost-first, captures, names and from', () => {
  const find = (pattern, s, from) => compileRegex(pattern).exec(s, from);
  assert.equal(find('a|ab', 'ab').text, 'a');
  assert.deepEqual(find('(a|ab)(c|bcd)', 'abcd').groups.map((g) => g.text),
    ['abcd', 'a', 'bcd']);
  assert.deepEqual(find('((a)|b)*', 'ab').groups.map((g) => g && g.text), ['ab', 'b', 'a']);
  assert.deepEqual(find('(a)|(b)', 'b').groups.map((g) => g && g.text), ['b', null, 'b']);
  assert.deepEqual(compileRegex('(?P<x>a)(?<y>b)').groupNames, ['', 'x', 'y']);
  assert.equal(compileRegex('(a)(?:b)(c)').numGroups, 2);
  assert.equal(find('b', 'abcb', 2).index, 3);
  assert.equal(find('^b', 'ab', 1), null);
  assert.deepEqual([find('😀', 'a😀b').index, find('😀', 'a😀b').end], [1, 3]);
  assert.equal(find('(a+)+$', `${'a'.repeat(40)}b`), null);
});

test('bad patterns are Go\'s errors, word for word', () => {
  const bad = (pattern, message) => fails(
    `regex.match(${quoted(pattern)}, "a")`, `regex.match: error parsing regexp: ${message}`,
  );
  bad('++', 'missing argument to repetition operator: `+`');
  bad('a**', 'invalid nested repetition operator: `**`');
  bad('a{2,1}', 'invalid repeat count: `{2,1}`');
  bad('(a{100}){11}', 'invalid repeat count: `{11}`');
  bad('a(', 'missing closing ): `a(`');
  bad('a)', 'unexpected ): `a)`');
  bad('[a', 'missing closing ]: `[a`');
  bad('[z-a]', 'invalid character class range: `z-a`');
  bad('[[:foo:]]', 'invalid character class range: `[:foo:]`');
  bad('\\p{Foo}', 'invalid character class range: `\\p{Foo}`');
  bad('\\1', 'invalid escape sequence: `\\1`');
  bad('\\q', 'invalid escape sequence: `\\q`');
  bad('(?=a)', 'invalid or unsupported Perl syntax: `(?=`');
  bad('(?x)a', 'invalid or unsupported Perl syntax: `(?x`');
  bad('(?P<>a)', 'invalid named capture: `(?P<>`');
  bad('a\\', 'trailing backslash at end of expression: ``');
});

test('operand errors are OPA\'s; regex.is_valid never errors', () => {
  fails('regex.match(input, "a")',
    'regex.match: operand 1 must be string but got number', '1');
  fails('regex.match("a", input)',
    'regex.match: operand 2 must be string but got number', '1');
  fails('regex.match("[", input)',
    'regex.match: operand 2 must be string but got number', '1');
  assert.equal(value('regex.is_valid(input)', '"a"'), true);
  assert.equal(value('regex.is_valid(input)', 'null'), false);
  assert.equal(value('regex.is_valid(input)', '[1]'), false);
});
