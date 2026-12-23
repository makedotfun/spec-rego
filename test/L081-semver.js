// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, strict Semantic Versioning 2.0.0 underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};
const invalid = (expr, pos, text, input) => fails(expr, 'eval_builtin_error',
  `semver.compare: operand ${pos}: string "${text}" is not a valid SemVer`, input);

test('the examples: compare', () => {
  is('semver.compare("1.0.0", "2.0.0")', '-1');
  is('semver.compare("2.0.0", "1.0.0")', '1');
  is('semver.compare("1.0.0", "1.0.0")', '0');
  invalid('semver.compare("1", "1.0.0")', 1, '1');
  invalid('semver.compare("1.0.0", "1")', 2, '1');
  invalid('semver.compare("1.02.3", "1.2.3")', 1, '1.02.3');
  invalid('semver.compare("1.2.3", "1.2.3-01")', 2, '1.2.3-01');
  invalid('semver.compare("1.2.3-", "1.2.3")', 1, '1.2.3-');
  is('semver.compare("1.2.3-0", "1.2.3-1")', '-1');
  is('semver.compare("1.2.3+01", "1.2.3+2")', '0');
});

test('the examples: is_valid', () => {
  is('semver.is_valid("1.0.0")', 'true');
  is('semver.is_valid("1")', 'false');
  is('semver.is_valid(1)', 'false');
  is('semver.is_valid("01.2.3")', 'false');
  is('semver.is_valid("1.02.3")', 'false');
  is('semver.is_valid("1.2.03")', 'false');
  is('semver.is_valid("1.2.3-01")', 'false');
  is('semver.is_valid("1.2.3-alpha.01")', 'false');
  is('semver.is_valid("1.2.3-")', 'false');
  is('semver.is_valid("1.2.3+")', 'false');
  is('semver.is_valid("0.0.0")', 'true');
  is('semver.is_valid("1.2.3-0")', 'true');
  is('semver.is_valid("1.2.3-0a")', 'true');
  is('semver.is_valid("1.2.3+01")', 'true');
});

test('is_valid: every other shape is false, never an error', () => {
  for (const bad of ['', 'v1.2.3', 'V1.2.3', '1.2', '1.2.3.4', '1.2.x', '-1.2.3', '1.-2.3',
    ' 1.2.3', '1.2.3 ', '1.2.3-alpha_beta', '1.2.3-alpha..1', '1.2.3-.alpha', '1.2.3-alpha.',
    '1.2.3+meta..x', '1.2.3++x', '1.2.3-+x', '1.2.3-alpha+meta+more', '1..3', '.1.2.3',
    '1.2.3\n', '１.2.3']) {
    is('semver.is_valid(input)', 'false', JSON.stringify(bad));
  }
  for (const good of ['1.2.3-alpha', '1.2.3-alpha.1', '1.2.3-0.3.7', '1.2.3-x-y-z.-',
    '1.2.3---', '1.2.3+21AF26D3', '1.2.3-alpha+001', '10.20.30']) {
    is('semver.is_valid(input)', 'true', JSON.stringify(good));
  }
  for (const input of ['null', 'true', '1.5', '"1.2.3"', '["1.2.3"]', '{"a": 1}']) {
    is('semver.is_valid(input)', input === '"1.2.3"' ? 'true' : 'false', input);
  }
});

test('core numbers: numeric order and the int64 bound', () => {
  is('semver.compare("1.9.0", "1.10.0")', '-1');
  is('semver.compare("2.0.0", "10.0.0")', '-1');
  is('semver.compare("0.0.1", "0.0.0")', '1');
  is('semver.is_valid("9223372036854775807.0.0")', 'true');
  is('semver.is_valid("9223372036854775808.0.0")', 'false');
  is('semver.is_valid("1.99999999999999999999.0")', 'false');
  invalid('semver.compare("9223372036854775808.0.0", "1.0.0")', 1, '9223372036854775808.0.0');
});

test('pre-release precedence is SemVer section 11', () => {
  const chain = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta',
    '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0'];
  for (let i = 0; i + 1 < chain.length; i += 1) {
    is(`semver.compare("${chain[i]}", "${chain[i + 1]}")`, '-1');
    is(`semver.compare("${chain[i + 1]}", "${chain[i]}")`, '1');
  }
  is('semver.compare("1.0.0-1", "1.0.0-alpha")', '-1'); // numeric below alphanumeric
  is('semver.compare("1.0.0-alpha", "1.0.0-beta")', '-1'); // ASCII order
  is('semver.compare("1.0.0-B", "1.0.0-a")', '-1'); // ASCII: uppercase below lowercase
  is('semver.compare("1.0.0-2", "1.0.0-10")', '-1'); // numeric, not lexical
  is('semver.compare("1.0.0-rc.1+build.1", "1.0.0-rc.1+build.2")', '0');
  is('semver.compare("1.0.0+build", "1.0.0")', '0');
  // A pre-release number beyond int64 still compares exactly, by magnitude.
  is('semver.compare("1.0.0-99999999999999999999999", "1.0.0-100000000000000000000000")', '-1');
  is('semver.is_valid("1.0.0-99999999999999999999999")', 'true');
});

test('compare errors: operand order, types and quoting', () => {
  invalid('semver.compare("x", "y")', 1, 'x'); // the first bad operand is named
  fails('semver.compare(input, "1.0.0")', 'eval_type_error',
    'semver.compare: operand 1 must be string but got number', '1');
  fails('semver.compare("1.0.0", input)', 'eval_type_error',
    'semver.compare: operand 2 must be string but got array', '[]');
  // Both operands are type-checked before either is parsed.
  fails('semver.compare("x", input)', 'eval_type_error',
    'semver.compare: operand 2 must be string but got number', '1');
  // The offending string is Go-quoted in the message.
  fails('semver.compare(input, "1.0.0")', 'eval_builtin_error',
    'semver.compare: operand 1: string "a\\"b\\nc" is not a valid SemVer',
    JSON.stringify('a"b\nc'));
});
