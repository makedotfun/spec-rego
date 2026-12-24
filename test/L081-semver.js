// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('the SemVer 2.0.0 precedence chain', () => {
  const chain = [
    '1.0.0-alpha',
    '1.0.0-alpha.1',
    '1.0.0-alpha.beta',
    '1.0.0-beta',
    '1.0.0-beta.2',
    '1.0.0-beta.11',
    '1.0.0-rc.1',
    '1.0.0',
  ];
  for (let i = 0; i + 1 < chain.length; i += 1) {
    is(`semver.compare("${chain[i]}", "${chain[i + 1]}")`, '-1');
    is(`semver.compare("${chain[i + 1]}", "${chain[i]}")`, '1');
    is(`semver.compare("${chain[i]}", "${chain[i]}")`, '0');
  }
});

test('core, build metadata and identifier order', () => {
  is('semver.compare("2.1.1", "2.1.0")', '1');
  is('semver.compare("1.0.0+build.1", "1.0.0+other")', '0');
  is('semver.compare("1.0.0-rc.1+build", "1.0.0")', '-1');
  is('semver.compare("1.0.0-1", "1.0.0-alpha")', '-1');
  is('semver.compare("1.0.0-alpha", "1.0.0-beta")', '-1');
  is('semver.compare("18446744073709551615.0.0", "1.0.0")', '1');
});

test('a numeric pre-release identifier past uint64 compares as text', () => {
  // Masterminds/semver parses numeric identifiers with ParseUint(..., 64); past that the
  // identifier is alphanumeric for ordering, so text order decides between two of them.
  is('semver.compare("1.0.0-100000000000000000000", "1.0.0-99999999999999999999")', '-1');
  is('semver.compare("1.0.0-99999999999999999999", "1.0.0-1")', '1');
  is('semver.is_valid("1.0.0-99999999999999999999")', 'true');
});

test('strict validity', () => {
  for (const v of ['1.2.3', '0.0.0', '1.2.3-0', '1.2.3-0a', '1.2.3+01', '1.2.3-x-y-z.-']) {
    is(`semver.is_valid("${v}")`, 'true');
  }
  for (const v of [
    '',
    '1',
    '1.2',
    '1.2.3.4',
    'v1.2.3',
    ' 1.2.3',
    '1.2.3 ',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    '1.2.3-01',
    '1.2.3-',
    '1.2.3+',
    '1.2.3-alpha..1',
    '1.2.3-alpha_1',
    '18446744073709551616.0.0',
  ]) {
    is(`semver.is_valid("${v}")`, 'false');
  }
  is('semver.is_valid(input)', 'false', '1');
  is('semver.is_valid(input)', 'false', 'null');
  is('semver.is_valid(input)', 'false', '["1.2.3"]');
});

test('compare errors name the first bad operand', () => {
  fails(
    'semver.compare("1", "also-bad")',
    'eval_builtin_error',
    'semver.compare: operand 1: string "1" is not a valid SemVer',
  );
  fails(
    'semver.compare("1.0.0", "1.02.3")',
    'eval_builtin_error',
    'semver.compare: operand 2: string "1.02.3" is not a valid SemVer',
  );
  fails('semver.compare(input, "1.0.0")', 'eval_type_error', 'semver.compare: operand 1 must be string but got number', '1');
  fails('semver.compare("1.0.0", input)', 'eval_type_error', 'semver.compare: operand 2 must be string but got boolean', 'true');
});
