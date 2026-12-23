// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr) => {
  const out = rego({ query: `x := ${expr}` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected) => assert.equal(valueOf(expr), expected, expr);
const fails = (expr, message) => {
  assert.throws(() => rego({ query: `x := ${expr}`, strict: true }), (err) => {
    assert.equal(err.code, 'eval_builtin_error', expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('is_valid accepts strict versions', () => {
  is('semver.is_valid("0.0.0")', 'true');
  is('semver.is_valid("1.2.3")', 'true');
  is('semver.is_valid("1.2.3-alpha.1")', 'true');
  is('semver.is_valid("1.2.3-0")', 'true');
  is('semver.is_valid("1.2.3-0a")', 'true');
  is('semver.is_valid("1.2.3+01")', 'true');
  is('semver.is_valid("1.2.3-rc.1+build.5")', 'true');
});

test('is_valid rejects everything else, including non-strings', () => {
  is('semver.is_valid("1")', 'false');
  is('semver.is_valid("1.2")', 'false');
  is('semver.is_valid("v1.2.3")', 'false');
  is('semver.is_valid("01.2.3")', 'false');
  is('semver.is_valid("1.02.3")', 'false');
  is('semver.is_valid("1.2.03")', 'false');
  is('semver.is_valid("1.2.3-01")', 'false');
  is('semver.is_valid("1.2.3-alpha.01")', 'false');
  is('semver.is_valid("1.2.3-")', 'false');
  is('semver.is_valid("1.2.3+")', 'false');
  is('semver.is_valid("1.2.3-alpha..1")', 'false');
  is('semver.is_valid("1.2.3-alpha_beta")', 'false');
  is('semver.is_valid("")', 'false');
  is('semver.is_valid(1)', 'false');
  is('semver.is_valid(null)', 'false');
  // OPA stores the core numbers as Go int64.
  is('semver.is_valid("9223372036854775807.0.0")', 'true');
  is('semver.is_valid("9223372036854775808.0.0")', 'false');
  is('semver.is_valid("1.9223372036854775808.0")', 'false');
  is('semver.is_valid("1.0.9223372036854775808")', 'false');
  is('semver.is_valid("1.2.3-9223372036854775808")', 'true');
});

test('compare orders by the three numbers, then pre-release', () => {
  is('semver.compare("1.0.0", "2.0.0")', '-1');
  is('semver.compare("2.0.0", "1.0.0")', '1');
  is('semver.compare("1.0.0", "1.0.0")', '0');
  is('semver.compare("1.0.0-alpha", "1.0.0")', '-1');
  is('semver.compare("1.0.0-alpha", "1.0.0-alpha.1")', '-1');
  is('semver.compare("1.0.0-alpha.1", "1.0.0-alpha.beta")', '-1');
  is('semver.compare("1.0.0-alpha.beta", "1.0.0-beta")', '-1');
  is('semver.compare("1.0.0-beta", "1.0.0-beta.2")', '-1');
  is('semver.compare("1.0.0-beta.2", "1.0.0-beta.11")', '-1');
  is('semver.compare("1.0.0-beta.11", "1.0.0-rc.1")', '-1');
  is('semver.compare("1.0.0-rc.1", "1.0.0")', '-1');
  is('semver.compare("1.2.3+01", "1.2.3+2")', '0');
});

test('compare names the invalid operand', () => {
  fails(
    'semver.compare("1", "1.0.0")',
    'semver.compare: operand 1: string "1" is not a valid SemVer',
  );
  fails(
    'semver.compare("1.0.0", "1")',
    'semver.compare: operand 2: string "1" is not a valid SemVer',
  );
  fails(
    'semver.compare("1.02.3", "1.2.3")',
    'semver.compare: operand 1: string "1.02.3" is not a valid SemVer',
  );
  fails(
    'semver.compare("bad", "also-bad")',
    'semver.compare: operand 1: string "bad" is not a valid SemVer',
  );
  fails(
    'semver.compare("", "1.0.0")',
    'semver.compare: operand 1: string "" is not a valid SemVer',
  );
});

test('is_valid is total over non-strings and compare ignores build metadata', () => {
  is('semver.is_valid(true)', 'false');
  is('semver.is_valid([1, 2, 3])', 'false');
  is('semver.is_valid({"a": 1})', 'false');
  is('semver.compare("1.0.0-alpha+build", "1.0.0-alpha")', '0');
  is('semver.compare("1.0.0-1", "1.0.0-alpha")', '-1');
});
