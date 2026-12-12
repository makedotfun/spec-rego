// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Expected
// outcomes are OPA v1.23.0's, from examples/L079-glob.json (OPA's own conformance suite) and
// from gobwas/glob v1.1.0's documentation.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { globMatch } from '../src/builtins/glob/match.js';
import { quoteMeta } from '../src/builtins/glob/quote.js';

const value = (query) => JSON.parse(rego({ query })).map((row) => row.expressions[0].value);

function match(pattern, delims, subject) {
  const d = delims === null ? 'null' : `[${delims.map((s) => JSON.stringify(s)).join(', ')}]`;
  return value(`glob.match(${JSON.stringify(pattern)}, ${d}, ${JSON.stringify(subject)})`);
}

function strictError(query, code, message) {
  assert.throws(() => rego({ query, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('`*` stops at the delimiter, `**` crosses it', () => {
  assert.deepEqual(match('*.github.com', ['.'], 'api.github.com'), [true]);
  assert.deepEqual(match('api.**.com', ['.'], 'api.github.com'), [true]);
  assert.deepEqual(match('api.**.com', ['.'], 'api.cdn.github.com'), [true]);
  assert.deepEqual(match('*:github:com', [':'], 'api:github:com'), [true]);
  assert.deepEqual(match('*.github.com', ['.'], 'api.not-github.com'), [false]);
  assert.deepEqual(match('*', ['.'], 'foo'), [true]);
  assert.deepEqual(match('*', ['.'], 'foo.bar'), [false]);
  assert.deepEqual(match('*', ['.', '/'], 'a/b'), [false]);
  assert.deepEqual(match('*?*', ['.', '/'], 'api.github.com'), [false]);
  assert.deepEqual(match('*?*', ['.', '/'], 'abc'), [true]);
});

test('character classes and `?`', () => {
  assert.deepEqual(match('[abc]at', [], 'cat'), [true]);
  assert.deepEqual(match('[abc]at', [], 'fat'), [false]);
  assert.deepEqual(match('[!abc]at', [], 'fat'), [true]);
  assert.deepEqual(match('[!abc]at', [], 'cat'), [false]);
  assert.deepEqual(match('[a-c]at', [], 'bat'), [true]);
  assert.deepEqual(match('[a-c]at', [], 'fat'), [false]);
  assert.deepEqual(match('[!a-c]at', [], 'bat'), [false]);
  assert.deepEqual(match('[!a-c]at', [], 'fat'), [true]);
  assert.deepEqual(match('?at', [], 'fat'), [true]);
  assert.deepEqual(match('?at', [], 'at'), [false]);
  assert.deepEqual(match('?at', ['f'], 'bat'), [true]);
  assert.deepEqual(match('?at', ['f'], 'fat'), [false]);
});

test('alternatives, the empty delimiter list, and null delimiters', () => {
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'cat'), [true]);
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'bat'), [true]);
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'fat'), [true]);
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'rat'), [true]);
  assert.deepEqual(match('{cat,bat,[fr]at}', [], 'at'), [false]);
  assert.deepEqual(match('*', [], 'foo'), [true]);
  assert.deepEqual(match('*', [], 'foo.bar'), [false]);
  assert.deepEqual(match('*', null, 'foo.bar'), [true]);
  assert.deepEqual(match('foo*', null, 'foo.bar'), [true]);
});

test('wildcards between literals, and `**` is not a globstar', () => {
  assert.deepEqual(match('?', null, ''), [false]);
  assert.deepEqual(match('[!0-9]', null, ''), [false]);
  assert.deepEqual(match('a/*/b', null, 'a/b'), [false]);
  assert.deepEqual(match('a/*/b', null, 'a/x/b'), [true]);
  assert.deepEqual(match('a/**/b', null, 'a/b'), [false]);
  assert.deepEqual(match('a/**/b', null, 'a//b'), [true]);
  assert.deepEqual(match('**/x', null, 'x'), [false]);
  assert.deepEqual(match('{**/,}x', null, 'x'), [true]);
  assert.deepEqual(match('***', ['.'], ''), [true]);
  assert.deepEqual(match('\\*', null, '*'), [true]);
  assert.deepEqual(match('\\*', null, 'a'), [false]);
});

test('glob.quote_meta escapes only the meta characters', () => {
  assert.deepEqual(value('glob.quote_meta("*.github.com")'), ['\\*.github.com']);
  assert.deepEqual(value('glob.quote_meta("api.github.com")'), ['api.github.com']);
  assert.deepEqual(value('glob.quote_meta("{a,b}[c]?")'), ['\\{a,b\\}\\[c\\]\\?']);
  assert.deepEqual(value('glob.quote_meta("")'), ['']);
  assert.deepEqual(value('glob.quote_meta("a,b-c!d")'), ['a,b-c!d']);
});

test('operand errors, strict and not', () => {
  strictError('glob.match(1, ["."], "x")', 'eval_type_error', 'glob.match: operand 1 must be string but got number');
  strictError('glob.match("*", 1, "x")', 'eval_type_error', 'glob.match: operand 2 must be one of {array, null} but got number');
  strictError('glob.match("*", [1], "x")', 'eval_type_error', 'glob.match: operand 2 must be array of strings but got array containing number');
  strictError('glob.match("*", ["ab"], "x")', 'eval_type_error', 'glob.match: operand 2 must be array of runes but got array containing string');
  strictError('glob.match("*", ["."], 1)', 'eval_type_error', 'glob.match: operand 3 must be string but got number');
  strictError('glob.quote_meta(1)', 'eval_type_error', 'glob.quote_meta: operand 1 must be string but got number');
  strictError('glob.match("[", null, "x")', 'eval_builtin_error', 'glob.match: glob: syntax error at 1: unclosed `[`');
  strictError('glob.match("{a,b", null, "x")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unclosed `{`');
  strictError('glob.match("a\\\\", null, "x")', 'eval_builtin_error', 'glob.match: glob: syntax error at 2: unexpected end of input');
  assert.deepEqual(match('[', null, 'x'), []);
  assert.deepEqual(match('{a,b', null, 'x'), []);
});

test('the matcher alone: edges a query never reaches', () => {
  const seps = (...chars) => new Set(chars);
  assert.equal(globMatch('', seps(), ''), true);
  assert.equal(globMatch('', seps(), 'a'), false);
  assert.equal(globMatch('*', seps(), ''), true);
  assert.equal(globMatch('**', seps('.'), 'a.b.c'), true);
  assert.equal(globMatch('**', seps('.'), ''), true);
  assert.equal(globMatch('a**b', seps('.'), 'a.x.b'), true);
  assert.equal(globMatch('a*b', seps('.'), 'a.xb'), false);
  assert.equal(globMatch('[.]', seps('.'), '.'), true);
  assert.equal(globMatch('[.]', seps('.'), 'a'), false);
  assert.equal(globMatch('?', seps('.'), '.'), false);
  assert.equal(globMatch('[!a]', seps(), 'b'), true);
  assert.equal(globMatch('{a,{b,c}}', seps(), 'c'), true);
  assert.equal(globMatch('{a,{b,c}}', seps(), 'd'), false);
  assert.equal(globMatch('\\\\', seps(), '\\'), true);
  assert.equal(globMatch('[a-z]', seps(), 'm'), true);
  assert.equal(globMatch('[a-z]', seps(), 'A'), false);
  assert.throws(() => globMatch('}', seps(), '}'), (err) => err.message === 'glob: syntax error at 0: unexpected `}`');
  assert.equal(quoteMeta('*.github.com'), '\\*.github.com');
  assert.equal(quoteMeta(''), '');
  for (const s of ['*.github.com', '{a,b}', '[abc]', 'a/b', '?', 'x']) {
    assert.equal(globMatch(quoteMeta(s), seps(), s), true);
    assert.equal(globMatch(quoteMeta(s), seps(), `${s}z`), false);
  }
});
