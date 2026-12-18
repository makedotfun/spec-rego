// L079-glob: glob.match (gobwas/glob v1.1.0 semantics) and glob.quote_meta.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalValue = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].expressions[0].value;

function expectError(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, strict: true, ...extra }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('glob.match delimiters: null vs [] vs custom and Unicode runes', () => {
  assert.equal(evalValue('glob.match("*", null, "a.b")'), true);
  assert.equal(evalValue('glob.match("*", [], "a.b")'), false);
  assert.equal(evalValue('glob.match("*", [], "ab")'), true);
  assert.equal(evalValue('glob.match("*", [".", "/"], "a/b")'), false);
  assert.equal(evalValue('glob.match("**", [".", "/"], "a.b/c")'), true);
  assert.equal(evalValue('glob.match("***", ["."], "a.b")'), true);
  assert.equal(evalValue('glob.match("a*b", ["\\ud83d\\ude00"], "a\\ud83d\\ude00b")'), false);
  assert.equal(evalValue('glob.match("a*b", ["\\ud83d\\ude00"], "a\\ud83d\\ude01b")'), true);
  assert.equal(evalValue('glob.match("?", ["."], ".")'), false);
  assert.equal(evalValue('glob.match("?", null, "\\ud83d\\ude00")'), true);
});

test('glob.match character classes, ranges, escapes, and alternatives', () => {
  assert.equal(evalValue('glob.match("[a-c]at", null, "bat")'), true);
  assert.equal(evalValue('glob.match("[!a-c]at", null, "bat")'), false);
  assert.equal(evalValue('glob.match("[!a-c]at", null, "")'), false);
  assert.equal(evalValue('glob.match("[.-/]", ["."], ".")'), true);
  assert.equal(evalValue('glob.match("[ab-z]", null, "-")'), true);
  assert.equal(evalValue('glob.match("[ab-z]", null, "c")'), false);
  assert.equal(evalValue('glob.match("[\\\\-a]", null, "]")'), true);
  assert.equal(evalValue('glob.match("[]-a]", null, "^")'), true);
  assert.equal(evalValue('glob.match("[a\\\\]]", null, "]")'), true);
  assert.equal(evalValue('glob.match("}", null, "}")'), true);
  assert.equal(evalValue('glob.match("a,b", null, "a,b")'), true);
  assert.equal(evalValue('glob.match("{}", null, "")'), true);
  assert.equal(evalValue('glob.match("{**/,}x", ["/"], "x")'), true);
  assert.equal(evalValue('glob.match("*{*0,}", null, "123")'), true);
  assert.equal(evalValue('glob.match("a*ant", null, "ant")'), false);
  assert.equal(evalValue('glob.match("a*a*a*a*a*a*b", null, "aaaaaaaaaaaaaaaaaaaa")'), false);
});

test('glob.match syntax and operand errors match OPA messages and UTF-8 offsets', () => {
  expectError('glob.match("{a,b", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unclosed `{`');
  expectError('glob.match("[]", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 2: could not parse range');
  expectError('glob.match("[a-b", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unexpected end of input');
  expectError('glob.match("[abc\\\\", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 5: unexpected end of input');
  expectError('glob.match("a\\\\", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 2: trailing backslash');
  expectError('glob.match("[z-a]", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 5: range hi character is less than lo');
  expectError(
    'glob.match("\\ud83d\\ude00[z-a]", null, "a")',
    'eval_builtin_error',
    'glob.match: glob: syntax error at 9: range hi character is less than lo',
  );
  expectError('glob.match("[a-z0]", null, "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 5: expected close range character');
  expectError('glob.match(input[0], input[1], input[2])', 'eval_type_error', 'glob.match: operand 1 must be string but got number', { input: '[1, null, "a"]' });
  expectError('glob.match(input[0], input[1], input[2])', 'eval_type_error', 'glob.match: operand 2 must be one of {array, null} but got string', { input: '["a", "x", "a"]' });
  expectError('glob.match(input[0], input[1], input[2])', 'eval_type_error', 'glob.match: operand 2 must be array of strings but got array containing number', { input: '["a", [1], "a"]' });
  expectError('glob.match(input[0], input[1], input[2])', 'eval_type_error', 'glob.match: operand 2 must be array of runes but got array containing string', { input: '["a", ["ab"], "a"]' });
  expectError('glob.match(input[0], input[1], input[2])', 'eval_type_error', 'glob.match: operand 3 must be string but got number', { input: '["a", null, 1]' });
  assert.equal(rego({ query: 'glob.match("[", null, "a")', strict: false }), '[]');
});

test('glob.quote_meta escapes only the 7 glob meta characters', () => {
  assert.equal(evalValue('glob.quote_meta("*?\\\\[]{}!,-a")'), '\\*\\?\\\\\\[\\]\\{\\}!,-a');
  assert.equal(evalValue('p := glob.quote_meta(input); glob.match(p, ["."], input)', { input: '"*{a,b}[0-9]?\\\\.x"' }), true);
  expectError('glob.quote_meta(input)', 'eval_type_error', 'glob.quote_meta: operand 1 must be string but got number', { input: '1' });
});

test('patterns whose cache keys read the same share the first one compiled', () => {
  assert.deepEqual(evalValue('[glob.match("-", null, ""), glob.match("", ["-"], "")]'), [false, false]);
  assert.deepEqual(evalValue('[glob.match("", ["-"], ""), glob.match("-", null, "")]'), [true, true]);
});
