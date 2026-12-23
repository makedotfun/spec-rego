// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's, gobwas/glob underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const quoted = (s) => JSON.stringify(s);
const match = (pattern, delimiters, s) => value(
  `glob.match(${quoted(pattern)}, ${delimiters === null ? 'null' : quoted(delimiters)}, ${quoted(s)})`,
);
const is = (pattern, delimiters, s, expected) => assert.equal(
  match(pattern, delimiters, s), expected, `${pattern} / ${s}`,
);
const fails = (expr, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('the examples', () => {
  is('*.github.com', ['.'], 'api.github.com', true);
  is('api.**.com', ['.'], 'api.cdn.github.com', true);
  is('*:github:com', [':'], 'api:github:com', true);
  is('*.github.com', ['.'], 'api.not-github.com', false);
  is('[abc]at', [], 'cat', true);
  is('[!abc]at', [], 'fat', true);
  is('[a-c]at', [], 'bat', true);
  is('[!a-c]at', [], 'bat', false);
  is('?at', ['f'], 'fat', false);
  is('{cat,bat,[fr]at}', [], 'rat', true);
  is('{cat,bat,[fr]at}', [], 'at', false);
  is('*', ['.'], 'foo.bar', false);
  is('*', [], 'foo.bar', false);
  is('*', null, 'foo.bar', true);
  is('?', null, '', false);
  is('[!0-9]', null, '', false);
  is('a/*/b', null, 'a/b', false);
  is('a/**/b', null, 'a//b', true);
  is('**/x', null, 'x', false);
  is('{**/,}x', null, 'x', true);
  is('***', ['.'], '', true);
  is('*?*', ['.', '/'], 'api.github.com', false);
  is('\\*', null, '*', true);
  assert.equal(value('glob.quote_meta("*.github.com")'), '\\*.github.com');
});

test('delimiters limit only * and ?', () => {
  is('[!a]', ['.'], '.', true);
  is('[.]', ['.'], '.', true);
  is('?', ['.'], '.', false);
  is('**', ['.'], 'a.b', true);
  is('*', ['😀'], 'a😀b', false);
  is('?', null, '😀', true);
  is('[α-ω]', null, 'β', true);
});

test('gobwas/glob quirks', () => {
  is('{a,b', null, 'b', true);
  is('{}', null, '', true);
  is('a,b', null, 'a,b', true);
  is('a}b', null, 'a}b', true);
  is('abc\\', null, 'abc', true);
  is('\\', null, '', true);
  is('[-a]', null, '-', true);
  is('[ab-c]', null, '-', true);
  is('[a-a]', null, 'a', true);
  is('[\\]]', null, ']', true);
  is('***', ['.'], 'a.b', true);
});

test('bad patterns are gobwas/glob errors', () => {
  const bad = (pattern, message) => fails(
    `glob.match(${quoted(pattern)}, null, "a")`, `glob.match: ${message}`,
  );
  bad('[a-cx]', 'expected close range character');
  bad('[a-]', 'unexpected end of input');
  bad('[abc', 'unexpected end of input');
  bad('[]', 'could not parse range');
  bad('[!]', 'could not parse range');
  bad('[z-a]', "hi character 'a' should be greater than lo 'z'");
});

test('operand errors are OPA\'s, in OPA\'s order', () => {
  fails('glob.match(input, null, "a")',
    'glob.match: operand 1 must be string but got number', '1');
  fails('glob.match("*", input, "a")',
    'glob.match: operand 2 must be array but got string', '"."');
  fails('glob.match("*", [".."], "a")',
    'glob.match: operand 2 must be array of runes but got array containing string');
  fails('glob.match("*", [""], "a")',
    'glob.match: operand 2 must be array of runes but got array containing string');
  fails('glob.match("*", [1], "a")',
    'glob.match: operand 2 must be array of runes but got array containing number');
  fails('glob.match("*", null, input)',
    'glob.match: operand 3 must be string but got number', '1');
  fails('glob.match("[", null, input)',
    'glob.match: operand 3 must be string but got number', '1');
  fails('glob.quote_meta(input)',
    'glob.quote_meta: operand 1 must be string but got number', '1');
});

test('glob.quote_meta escapes only the meta characters', () => {
  assert.equal(value(`glob.quote_meta(${quoted('{foo*}')})`), '\\{foo\\*\\}');
  assert.equal(value(`glob.quote_meta(${quoted('*?\\[]{}a,b!-')})`), '\\*\\?\\\\\\[\\]\\{\\}a,b!-');
  assert.equal(value('glob.quote_meta("")'), '');
});
