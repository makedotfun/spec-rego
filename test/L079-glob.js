// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: `*` stays inside a delimiter segment, `**` crosses delimiters without
// being a globstar, `?` is one non-delimiter character, a class is one range or a list with `-` literal,
// alternatives nest and may be empty, `\c` is the literal c, an empty delimiter array defaults to ["."] while
// null is no delimiter, and quote_meta escapes asterisks only.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr, { input, strict } = {}) => {
  const modules = [`package test\np := ${expr}`];
  return JSON.parse(rego({ modules, query: 'data.test.p = x', input, strict })).map((row) => row.bindings.x);
};
const match = (pattern, delimiters, text) => {
  const delims = delimiters === null ? 'null' : JSON.stringify(delimiters);
  return run(`glob.match(${JSON.stringify(pattern)}, ${delims}, ${JSON.stringify(text)})`);
};
const fails = (expr, code, message, opts = {}) => {
  assert.throws(() => run(expr, { strict: true, ...opts }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};

test('literals, star and super star against delimiters', () => {
  assert.deepEqual(match('*.github.com', ['.'], 'api.github.com'), [true]);
  assert.deepEqual(match('*.github.com', ['.'], 'api.cdn.github.com'), [false]);
  assert.deepEqual(match('api.**.com', ['.'], 'api.cdn.github.com'), [true]);
  assert.deepEqual(match('api.**.com', ['.'], 'api.com'), [false]);
  assert.deepEqual(match('*:github:com', [':'], 'api:github:com'), [true]);
  assert.deepEqual(match('*', ['.', '/'], 'a/b'), [false]);
  assert.deepEqual(match('*', ['.', '/'], 'abc'), [true]);
  assert.deepEqual(match('a/*/b', null, 'a/x/b'), [true]);
  assert.deepEqual(match('a/*/b', null, 'a/b'), [false]);
  assert.deepEqual(match('a/**/b', null, 'a//b'), [true]);
  assert.deepEqual(match('a/**/b', null, 'a/b'), [false]);
  assert.deepEqual(match('**/x', null, 'x'), [false]);
  assert.deepEqual(match('***', ['.'], 'a.b'), [true]);
  assert.deepEqual(match('***', ['.'], ''), [true]);
  assert.deepEqual(match('', null, ''), [true]);
  assert.deepEqual(match('', null, 'a'), [false]);
  assert.deepEqual(match('a,b', null, 'a,b'), [true]);
});

test('empty delimiters default to dot, null is no delimiter', () => {
  assert.deepEqual(match('*', [], 'foo'), [true]);
  assert.deepEqual(match('*', [], 'foo.bar'), [false]);
  assert.deepEqual(match('*.github.com', [], 'api.github.com'), [true]);
  assert.deepEqual(match('*', null, 'foo.bar'), [true]);
  assert.deepEqual(match('foo*', null, 'foo.bar'), [true]);
  assert.deepEqual(match('*hub.com', null, 'api.cdn.github.com'), [true]);
});

test('single character wildcard', () => {
  assert.deepEqual(match('?at', [], 'fat'), [true]);
  assert.deepEqual(match('?at', [], 'at'), [false]);
  assert.deepEqual(match('?at', ['f'], 'fat'), [false]);
  assert.deepEqual(match('?at', ['f'], 'bat'), [true]);
  assert.deepEqual(match('?', null, ''), [false]);
  assert.deepEqual(match('?', ['.'], '.'), [false]);
  assert.deepEqual(match('?', null, '😀'), [true]);
  assert.deepEqual(match('??', null, '😀'), [false]);
});

test('character lists and ranges, negated and not', () => {
  assert.deepEqual(match('[abc]at', [], 'cat'), [true]);
  assert.deepEqual(match('[abc]at', [], 'fat'), [false]);
  assert.deepEqual(match('[!abc]at', [], 'fat'), [true]);
  assert.deepEqual(match('[!abc]at', [], 'cat'), [false]);
  assert.deepEqual(match('[a-c]at', [], 'bat'), [true]);
  assert.deepEqual(match('[a-c]at', [], 'fat'), [false]);
  assert.deepEqual(match('[!a-c]at', [], 'fat'), [true]);
  assert.deepEqual(match('[!a-c]at', [], 'bat'), [false]);
  assert.deepEqual(match('[!0-9]', null, ''), [false]);
  assert.deepEqual(match('[^a]', null, '^'), [true]);
  assert.deepEqual(match('[^a]', null, 'b'), [false]);
  assert.deepEqual(match('[!!]', null, 'a'), [true]);
  assert.deepEqual(match('[!!]', null, '!'), [false]);
});

test('a class is one range or a list with a literal dash', () => {
  assert.deepEqual(match('[a-z0-9]', null, 'z'), [true]);
  assert.deepEqual(match('[a-z0-9]', null, '-'), [true]);
  assert.deepEqual(match('[a-z0-9]', null, '5'), [false]);
  assert.deepEqual(match('[a-cx]', null, '-'), [true]);
  assert.deepEqual(match('[-a]', null, '-'), [true]);
  assert.deepEqual(match('[a-]', null, '-'), [true]);
  assert.deepEqual(match('[--0]', null, '.'), [true]);
  assert.deepEqual(match('[a\\-z]', null, '-'), [true]);
  assert.deepEqual(match('[a\\-z]', null, 'm'), [false]);
});

test('delimiters do not limit a class or a literal', () => {
  assert.deepEqual(match('[.]', ['.'], '.'), [true]);
  assert.deepEqual(match('[!a]', ['.'], '.'), [true]);
  assert.deepEqual(match('a.b', ['.'], 'a.b'), [true]);
});

test('alternatives, nested and empty', () => {
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'rat'), [true]);
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'at'), [false]);
  assert.deepEqual(match('{{a,b},c}d', null, 'bd'), [true]);
  assert.deepEqual(match('{{a,b},c}d', null, 'cd'), [true]);
  assert.deepEqual(match('{{a,b},c}d', null, 'd'), [false]);
  assert.deepEqual(match('{**/,}x', null, 'x'), [true]);
  assert.deepEqual(match('{**/,}x', ['/'], 'a/b/x'), [true]);
  assert.deepEqual(match('{}', null, ''), [true]);
  assert.deepEqual(match('{,}', null, ''), [true]);
  assert.deepEqual(match('{a}', null, 'a'), [true]);
  assert.deepEqual(match('*.{png,jpg}', ['.'], 'a.jpg'), [true]);
  assert.deepEqual(match('*.{png,jpg}', ['.'], 'a.b.jpg'), [false]);
  assert.deepEqual(match('{a\\,b,c}', null, 'a,b'), [true]);
});

test('backslash escapes the next character', () => {
  assert.deepEqual(match('\\*', null, '*'), [true]);
  assert.deepEqual(match('\\*', null, 'a'), [false]);
  assert.deepEqual(match('\\?', null, '?'), [true]);
  assert.deepEqual(match('\\\\', null, '\\'), [true]);
  assert.deepEqual(match('\\{a\\}', null, '{a}'), [true]);
  assert.deepEqual(match('a\\b', null, 'ab'), [true]);
  assert.deepEqual(match('[\\]]', null, ']'), [true]);
  assert.deepEqual(match('[\\!a]', null, '!'), [true]);
  assert.deepEqual(match('[\\!a]', null, 'b'), [false]);
});

test('unicode patterns, delimiters and strings match by code point', () => {
  assert.deepEqual(match('é*', null, 'éclair'), [true]);
  assert.deepEqual(match('*', ['😀'], 'a😀b'), [false]);
  assert.deepEqual(match('**', ['😀'], 'a😀b'), [true]);
  assert.deepEqual(match('[α-ω]', null, 'λ'), [true]);
});

test('quote_meta escapes asterisks only', () => {
  assert.deepEqual(run('glob.quote_meta("*.github.com")'), ['\\*.github.com']);
  assert.deepEqual(run(`glob.quote_meta(${JSON.stringify('a*b**c')})`), ['a\\*b\\*\\*c']);
  assert.deepEqual(run(`glob.quote_meta(${JSON.stringify('?[]{}!-,\\')})`), ['?[]{}!-,\\']);
  assert.deepEqual(run('glob.quote_meta("")'), ['']);
});

test('a malformed pattern is undefined, and a builtin error when strict', () => {
  assert.deepEqual(run('glob.match("{a,b", null, "a")'), []);
  fails('glob.match("{a,b", null, "a")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 4: unclosed `{`');
  fails('glob.match("[abc", null, "a")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 4: unclosed `[`');
  fails('glob.match("a\\\\", null, "a")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 2: unclosed `\\`');
  fails('glob.match("a}", null, "a}")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 1: unexpected `}`');
  fails('glob.match("[]", null, "a")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 0: empty character class');
  fails('glob.match("[!]", null, "a")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 0: empty character class');
  fails('glob.match("[z-a]", null, "m")', 'eval_builtin_error',
    'glob.match: glob: syntax error at 0: invalid range `z-a`');
});

test('delimiters must be single characters', () => {
  assert.deepEqual(run('glob.match("a::*", ["::"], "a::b")'), []);
  fails('glob.match("a::*", ["::"], "a::b")', 'eval_type_error',
    'glob.match: operand 2 must be array of single-character strings');
  fails('glob.match("a:*", [""], "a:b")', 'eval_type_error',
    'glob.match: operand 2 must be array of single-character strings');
});

test('operand type errors, in operand order', () => {
  fails('glob.match(input.p, null, "a")', 'eval_type_error',
    'glob.match: operand 1 must be string but got number', { input: '{"p":1}' });
  fails('glob.match("*", input.d, "a")', 'eval_type_error',
    'glob.match: operand 2 must be one of {null, array} but got string', { input: '{"d":"x"}' });
  fails('glob.match("*", input.d, "a")', 'eval_type_error',
    'glob.match: operand 2 must be array of strings but got array containing number', { input: '{"d":[1]}' });
  fails('glob.match("*", null, input.s)', 'eval_type_error',
    'glob.match: operand 3 must be string but got boolean', { input: '{"s":true}' });
  fails('glob.quote_meta(input.s)', 'eval_type_error',
    'glob.quote_meta: operand 1 must be string but got number', { input: '{"s":1}' });
});

test('the result is a captured boolean, false included', () => {
  const modules = ['package test\np contains x if { glob.match("*.github.com", ["."], "api.github.com", x) }'];
  const out = JSON.parse(rego({ modules, query: 'data.test.p = x' })).map((row) => row.bindings.x);
  assert.deepEqual(out, [[true]]);
  assert.deepEqual(run('glob.match("*.github.com", ["."], input) == false', { input: '"x"' }), [true]);
});
