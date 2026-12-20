// L079-glob: prebuilt tests. Expected outcomes are OPA v1.23.0's (gobwas/glob semantics).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, input) => JSON.parse(rego({ query, input })).map((row) => row.bindings?.x);
const match = (p, d, s) => bound('x := glob.match(input.p, input.d, input.s)', JSON.stringify({ p, d, s }))[0];
const quote = (s) => bound('x := glob.quote_meta(input)', JSON.stringify(s))[0];
const strictError = (query, input) => {
  try {
    rego({ query, input, strict: true });
  } catch (err) {
    return [err.code, err.message];
  }
  return null;
};
const matchError = (p, d, s) => strictError(
  'x := glob.match(input.p, input.d, input.s)', JSON.stringify({ p, d, s }),
);

test('stars, super stars and delimiters', () => {
  assert.equal(match('*.github.com', ['.'], 'api.github.com'), true);
  assert.equal(match('*.github.com', ['.'], 'api.cdn.github.com'), false);
  assert.equal(match('api.**.com', ['.'], 'api.cdn.github.com'), true);
  assert.equal(match('*', [], 'foo.bar'), false); // [] is the default ['.']
  assert.equal(match('*', null, 'foo.bar'), true); // null is no delimiter
  assert.equal(match('*', ['.', '/'], 'a/b'), false);
  assert.equal(match('*?*', ['.', '/'], 'abc'), true);
  assert.equal(match('***', ['.'], 'a.b'), true); // ** followed by *
  assert.equal(match('a***b', ['.'], 'a.x.b'), true);
  assert.equal(match('**a', null, 'a'), true);
  assert.equal(match('a/**/b', null, 'a/b'), false); // ** is not a globstar
  assert.equal(match('a/**/b', null, 'a//b'), true);
  assert.equal(match('', null, ''), true);
  assert.equal(match('', null, 'a'), false);
  assert.equal(match('*', ['a'], 'bcd'), true);
  assert.equal(match('*', ['a'], 'bad'), false);
  assert.equal(match('*', ['😀'], 'a😀b'), false);
  assert.equal(match('*', ['.', '.'], 'a.b'), false);
});

test('single wildcard and character classes', () => {
  assert.equal(match('?at', [], 'cat'), true);
  assert.equal(match('?', null, ''), false);
  assert.equal(match('?', ['.'], '.'), false);
  assert.equal(match('?', null, 'é'), true);
  assert.equal(match('?', null, '😀'), true);
  assert.equal(match('a?c', null, 'a😀c'), true);
  assert.equal(match('[abc]at', [], 'bat'), true);
  assert.equal(match('[!abc]at', [], 'fat'), true);
  assert.equal(match('[a-c]at', [], 'bat'), true);
  assert.equal(match('[!a-c]at', [], 'bat'), false);
  assert.equal(match('[!0-9]', null, ''), false);
  assert.equal(match('[.]', ['.'], '.'), true); // classes ignore delimiters
  assert.equal(match('[!a]', ['.'], '.'), true);
  assert.equal(match('[α-ω]', null, 'β'), true);
  assert.equal(match('[^a]', null, '^'), true); // ^ is a list member, not negation
  assert.equal(match('[^a]', null, 'b'), false);
  assert.equal(match('[!!]', null, 'a'), true);
  assert.equal(match('[!!]', null, '!'), false);
});

test('a class is a list or one range, never both', () => {
  for (const s of ['a', '-', 'z', 'A', 'Z']) assert.equal(match('[a-zA-Z]', null, s), true, s);
  for (const s of ['M', 'm', '0']) assert.equal(match('[a-zA-Z]', null, s), false, s);
  for (const s of ['a', '0', '-', '9']) assert.equal(match('[a0-9]', null, s), true, s);
  assert.equal(match('[a0-9]', null, '5'), false);
  assert.equal(match('[-a]', null, '-'), true);
  assert.equal(match('[a-]', null, '-'), true);
  assert.equal(match('[--]', null, '-'), true);
  assert.equal(match('[---]', null, '-'), true);
  assert.equal(match('[--0]', null, '.'), true); // the range '-' to '0'
  assert.equal(match('[--0]', null, '1'), false);
  assert.equal(match('[a\\-z]', null, '-'), true); // escaped '-' is a list member
  assert.equal(match('[a\\-z]', null, 'm'), false);
  assert.equal(match('[\\--0]', null, '.'), true); // escaped lo still starts a range
  assert.equal(match('[\\\\-a]', null, ']'), true); // the range '\' to 'a'
  assert.equal(match('[\\\\-a]', null, 'b'), false);
});

test('escapes inside and outside classes', () => {
  assert.equal(match('\\*', null, '*'), true);
  assert.equal(match('\\*', null, 'a'), false);
  assert.equal(match('a\\?b', null, 'a?b'), true);
  assert.equal(match('\\\\', null, '\\'), true);
  assert.equal(match('\\a', null, 'a'), true);
  assert.equal(match('a\\', null, 'a'), true); // a trailing backslash is dropped
  assert.equal(match('\\', null, ''), true);
  assert.equal(match('[\\]]', null, ']'), true);
  assert.equal(match('[\\\\]', null, '\\'), true);
  assert.equal(match('[[]', null, '['), true);
  assert.equal(match('[*]', null, '*'), true);
  assert.equal(match('[{]', null, '{'), true);
  assert.equal(match('[}]', null, '}'), true);
  assert.equal(match('[,]', null, ','), true);
  assert.equal(match('[\\!]', null, '!'), true);
  assert.equal(match('a,b', null, 'a,b'), true); // ',' outside braces is a literal
  assert.equal(match('a]b', null, 'a]b'), true);
  assert.equal(match('a!b-c', null, 'a!b-c'), true);
});

test('alternatives', () => {
  assert.equal(match('{cat,bat,[fr]at}', [], 'rat'), true);
  assert.equal(match('{cat,bat,[fr]at}', [], 'at'), false);
  assert.equal(match('{}', null, ''), true);
  assert.equal(match('{,}', null, ''), true);
  assert.equal(match('{a,}', null, ''), true);
  assert.equal(match('a{,b}c', null, 'ac'), true);
  assert.equal(match('a{,b}c', null, 'abc'), true);
  assert.equal(match('{a,{b,c}}d', null, 'cd'), true);
  assert.equal(match('{**/,}x', null, 'x'), true);
  assert.equal(match('{**/,}', ['.'], 'x'), false); // the star must not leak into the empty alternative
  assert.equal(match('{**/,}', ['.'], 'x/'), true);
  assert.equal(match('{**/,}', ['.'], ''), true);
  assert.equal(match('{*,a}', ['.'], 'a.b'), false);
  assert.equal(match('{*,}', ['.'], '.'), false);
  assert.equal(match('{a\\,b,c}', null, 'a,b'), true);
  assert.equal(match('\\{a\\}', null, '{a}'), true);
  assert.equal(match('{a,b', null, 'b'), true); // unterminated '{' is accepted
  assert.equal(match('a{b,c', null, 'ac'), true);
  assert.equal(match('{*.google.*,*.yandex.*}', ['.'], 'www.google.com'), true);
  assert.equal(match('{'.repeat(2000) + 'a' + '}'.repeat(2000), null, 'a'), true);
});

test('no exponential backtracking', () => {
  assert.equal(match('*a'.repeat(200) + 'b', null, 'a'.repeat(400)), false);
  assert.equal(match('{a,aa}'.repeat(100), null, 'a'.repeat(150)), true);
  assert.equal(match('**'.repeat(100) + 'b', ['.'], 'a.'.repeat(100)), false);
});

test('glob.quote_meta', () => {
  assert.equal(quote('*.github.com'), '\\*.github.com');
  assert.equal(quote('*?[]{}\\'), '\\*\\?\\[\\]\\{\\}\\\\');
  assert.equal(quote('a,b!-c.d'), 'a,b!-c.d');
  assert.equal(quote(''), '');
  assert.equal(quote('é😀'), 'é😀');
  for (const s of ['*?[]{}\\', 'a,b!-c.d', '{cat,bat}', '[a-z]', 'é😀*', '']) {
    const roundTrip = bound(
      'x := glob.match(glob.quote_meta(input), null, input)', JSON.stringify(s),
    )[0];
    assert.equal(roundTrip, true, s);
    assert.equal(match(quote(s), null, `${s}x`), false, s);
  }
});

test('syntax errors are builtin errors, undefined when not strict', () => {
  assert.deepEqual(matchError('[abc', null, 'a'), ['eval_builtin_error', 'glob.match: unexpected end of input']);
  assert.deepEqual(matchError('e[[a*', null, 'e'), ['eval_builtin_error', 'glob.match: unexpected end of input']);
  assert.deepEqual(matchError('[a\\]', null, 'a'), ['eval_builtin_error', 'glob.match: unexpected end of input']);
  assert.deepEqual(matchError('[]', null, 'a'), ['eval_builtin_error', 'glob.match: unexpected token ]']);
  assert.deepEqual(matchError('[!]', null, 'a'), ['eval_builtin_error', 'glob.match: unexpected token ]']);
  assert.deepEqual(matchError('}', null, '}'), ['eval_builtin_error', 'glob.match: unexpected token }']);
  assert.deepEqual(matchError('{a}}', null, 'a'), ['eval_builtin_error', 'glob.match: unexpected token }']);
  assert.deepEqual(matchError('[z-a]', null, 'm'), ['eval_builtin_error', 'glob.match: unexpected token -']);
  assert.deepEqual(matchError('[!z-a]', null, 'm'), ['eval_builtin_error', 'glob.match: unexpected token -']);
  assert.deepEqual(bound('x := glob.match("[abc", null, "a")'), []);
});

test('operand errors', () => {
  assert.deepEqual(matchError(1, null, 'a'),
    ['eval_type_error', 'glob.match: operand 1 must be string but got number']);
  assert.deepEqual(matchError('*', '.', 'a'),
    ['eval_type_error', 'glob.match: operand 2 must be one of {null, array} but got string']);
  assert.deepEqual(matchError('*', {}, 'a'),
    ['eval_type_error', 'glob.match: operand 2 must be one of {null, array} but got object']);
  assert.deepEqual(matchError('*', [1], 'a'),
    ['eval_type_error', 'glob.match: operand 2 must be array of strings but got array containing number']);
  assert.deepEqual(matchError('*', ['::'], 'a::b'),
    ['eval_type_error', 'glob.match: operand 2 must be array of single-character strings']);
  assert.deepEqual(matchError('*', [''], 'a'),
    ['eval_type_error', 'glob.match: operand 2 must be array of single-character strings']);
  assert.deepEqual(matchError('*', null, 1),
    ['eval_type_error', 'glob.match: operand 3 must be string but got number']);
  assert.deepEqual(strictError('x := glob.quote_meta(input)', '1'),
    ['eval_type_error', 'glob.quote_meta: operand 1 must be string but got number']);
  assert.deepEqual(bound('x := glob.match(input, null, "a")', '1'), []);
});
