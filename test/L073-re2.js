// L073. Exercise the program interface as well as both Rego entry points.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { compileRegex } from '../src/builtins/re2.js';
import { rego } from '../src/index.js';

test('RE2 captures are rune offsets and keep the last participating iteration', () => {
  const re = compileRegex('(?<part>😀(a)?)+');
  assert.deepEqual(re.names, ['', 'part', '']);
  assert.deepEqual(re.exec('x😀a😀'), [1, 4, 3, 4, 2, 3]);
  assert.deepEqual(re.exec('x😀a😀', 2), [3, 4, 3, 4, -1, -1]);
  assert.equal(compileRegex('^a').exec('😀a', 1), null);
  assert.deepEqual(compileRegex('(a?)*').exec(''), [0, 0, 0, 0]);
});

test('branch priority, lazy matches, skipped empty hits and optional captures', () => {
  assert.deepEqual([...compileRegex('(a|ab)(b)?').all('aba')], [[0, 2, 0, 1, 1, 2], [2, 3, 2, 3, -1, -1]]);
  assert.deepEqual([...compileRegex('a*').all('aa😀')], [[0, 2], [3, 3]]);
  assert.deepEqual(compileRegex('(?U)a+').exec('aaa'), [0, 1]);
  assert.deepEqual(compileRegex('(?U)a+?').exec('aaa'), [0, 3]);
  assert.deepEqual(compileRegex('(.*?a*)+').exec('aaabcd'), [0, 4, 3, 4]);
  assert.equal(compileRegex('^(a|aa)*b$').match('a'.repeat(100000)), false);
});

test('simple folds, Unicode class aliases and ASCII boundaries', () => {
  assert.ok(compileRegex('(?i)^[k][[:upper:]]ßΣµ$').match('KſẞςΜ'));
  assert.ok(!compileRegex('(?i)^[a-z]$').match('ı'));
  assert.ok(compileRegex('\\p{old-italic}\\p{Upper case_Letter}').match('𐌀Ω'));
  assert.ok(compileRegex('\\B汉\\b_').match('汉_'));
  assert.ok(compileRegex('\\Q[a]+\\E').match('[a]+'));
});

test('strict diagnostics, is_valid and malformed input', () => {
  const query = 'regex.match("[z-a]", "")';
  assert.equal(rego({ query }), '[]');
  assert.throws(() => rego({ query, strict: true }), {
    code: 'eval_builtin_error', message: 'regex.match: error parsing regexp: invalid character class range: `z-a`',
  });
  assert.equal(JSON.parse(rego({ query: 'regex.is_valid(input)', input: 'null' }))[0].expressions[0].value, false);
  assert.throws(() => compileRegex('a\ud800'), /invalid UTF-8/);
  assert.ok(compileRegex('�').match('\udc00'));
});

test('height, counted expansion and character-table budgets', () => {
  const nested = n => '('.repeat(n) + 'ab' + ')'.repeat(n);
  assert.ok(compileRegex(nested(999)).match('ab'));
  assert.throws(() => compileRegex(nested(1000)), /expression nests too deeply/);
  assert.throws(() => compileRegex('(a{21}){50}'), /invalid repeat count/);
  assert.ok(compileRegex('(?:a{1000}){0}').match(''));
  assert.throws(() => compileRegex('(xx?){1000}'.repeat(1000)), /expression too large/);
  assert.throws(() => compileRegex('\\pL'.repeat(27000)), /expression too large/);
});

test('classes of one set and repeats of one mode share their prefix before the depth is checked', () => {
  const valid = (n, body) => !tooDeep('('.repeat(n) + body + ')'.repeat(n));
  const tooDeep = source => {
    try {
      compileRegex(source);
      return false;
    } catch (error) {
      assert.match(error.message, /expression nests too deeply/);
      return true;
    }
  };
  assert.equal(valid(998, '[ab]x|[ba]y'), true);
  assert.equal(valid(998, '.x|[^\\n]y'), false);
  assert.equal(valid(997, 'a{2}x|a{2}?y'), false);
});
