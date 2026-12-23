// L079-glob: glob.match, glob.quote_meta (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// which is gobwas/glob's semantics, quirks included.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const match = (pattern, delimiters, s, opts) =>
  bound(`x := glob.match(${JSON.stringify(pattern)}, ${JSON.stringify(delimiters)}, ${JSON.stringify(s)})`, opts);
const strictError = (query, opts = {}) => {
  try {
    rego({ query, strict: true, ...opts });
  } catch (e) {
    return `${e.code}: ${e.message}`;
  }
  return 'no error';
};

test('delimiters bind * and ? only; ** crosses them, literals still stand', () => {
  assert.deepEqual(match('*', [], 'foo.bar'), [false]); // [] defaults to ["."]
  assert.deepEqual(match('*', null, 'foo.bar'), [true]);
  assert.deepEqual(match('api.**.com', ['.'], 'api.cdn.github.com'), [true]);
  assert.deepEqual(match('**/x', null, 'x'), [false]);
  assert.deepEqual(match('a/**/b', null, 'a//b'), [true]);
  assert.deepEqual(match('a/**/b', null, 'a/b'), [false]);
  assert.deepEqual(match('?', ['.'], '.'), [false]);
  assert.deepEqual(match('[!a]', ['.'], '.'), [true]); // a class is not bound by delimiters
  assert.deepEqual(match('[.]', ['.'], '.'), [true]);
  assert.deepEqual(match('*?*', ['.', '/'], 'a/b'), [false]);
});

test('classes: list or one range, ! negates, ^ is a list character', () => {
  assert.deepEqual(match('[abc]at', null, 'cat'), [true]);
  assert.deepEqual(match('[!a-c]at', null, 'fat'), [true]);
  assert.deepEqual(match('[^a]', null, '^'), [true]);
  assert.deepEqual(match('[^a]', null, 'b'), [false]);
  assert.deepEqual(match('[ab-c]', null, '-'), [true]); // - is literal in a list
  assert.deepEqual(match('[-a]', null, '-'), [true]);
  assert.deepEqual(match('[\\]a]', null, ']'), [true]);
  assert.deepEqual(match('[]-a]', null, '_'), [true]); // range ]-a
  assert.deepEqual(match('[!0-9]', null, ''), [false]);
  assert.deepEqual(match('?', null, ''), [false]);
});

test('alternatives nest and may be empty; escapes are literals', () => {
  assert.deepEqual(match('{cat,bat,[fr]at}', null, 'rat'), [true]);
  assert.deepEqual(match('{a,{b,c}}', null, 'c'), [true]);
  assert.deepEqual(match('{**/,}x', null, 'x'), [true]);
  assert.deepEqual(match('{}', null, ''), [true]);
  assert.deepEqual(match('\\*', null, '*'), [true]);
  assert.deepEqual(match('\\{a\\,b\\}', null, '{a,b}'), [true]);
  assert.deepEqual(match('a}b,c]d', null, 'a}b,c]d'), [true]);
});

test('gobwas quirks: unclosed { and a trailing backslash are not errors', () => {
  assert.deepEqual(match('{a,b', null, 'b'), [true]);
  assert.deepEqual(match('{', null, ''), [true]);
  assert.deepEqual(match('a\\', null, 'a'), [true]);
  assert.deepEqual(match('\\', null, ''), [true]);
});

test('invalid classes are undefined, and gobwas errors when strict', () => {
  for (const pattern of ['[abc', '[a-cx]', '[z-a]', '[]', '[!]', '[a-]']) {
    assert.deepEqual(match(pattern, null, 'a'), []);
  }
  assert.equal(strictError('x := glob.match("[abc", null, "a")'), 'eval_builtin_error: glob.match: unexpected end of input');
  assert.equal(
    strictError('x := glob.match("[a-cx]", null, "b")'),
    'eval_builtin_error: glob.match: expected close range character',
  );
  assert.equal(
    strictError('x := glob.match("[z-a]", null, "m")'),
    "eval_builtin_error: glob.match: hi character 'a' should be greater than lo 'z'",
  );
  assert.equal(strictError('x := glob.match("[]", null, "")'), 'eval_builtin_error: glob.match: could not parse range');
});

test('delimiters must be single runes; unicode counts code points', () => {
  assert.deepEqual(match('*', ['::'], 'a:b'), []);
  assert.deepEqual(match('*', [''], 'a'), []);
  assert.equal(
    strictError('x := glob.match("*", ["::"], "a")'),
    'eval_type_error: glob.match: operand 2 must be array of runes but got array containing string',
  );
  assert.deepEqual(match('?', null, '\u{1f600}'), [true]);
  assert.deepEqual(match('??', null, '\u{1f600}'), [false]);
  assert.deepEqual(match('*', ['\u{1f600}'], 'a\u{1f600}b'), [false]);
});

test('operand types, through input so the type checker does not answer first', () => {
  assert.equal(
    strictError('x := glob.match(input, null, "a")', { input: '1' }),
    'eval_type_error: glob.match: operand 1 must be string but got number',
  );
  assert.equal(
    strictError('x := glob.match("*", input, "a")', { input: '"."' }),
    'eval_type_error: glob.match: operand 2 must be array of runes but got string',
  );
  assert.equal(
    strictError('x := glob.match("*", null, input)', { input: '1' }),
    'eval_type_error: glob.match: operand 3 must be string but got number',
  );
});

test('glob.quote_meta escapes exactly the seven meta characters', () => {
  assert.deepEqual(bound(`x := glob.quote_meta(${JSON.stringify('*.github.com')})`), ['\\*.github.com']);
  assert.deepEqual(bound(`x := glob.quote_meta(${JSON.stringify('*?\\[]{}')})`), ['\\*\\?\\\\\\[\\]\\{\\}']);
  assert.deepEqual(bound(`x := glob.quote_meta(${JSON.stringify('!-,.^$')})`), ['!-,.^$']);
  assert.equal(
    strictError('x := glob.quote_meta(input)', { input: '1' }),
    'eval_type_error: glob.quote_meta: operand 1 must be string but got number',
  );
});
