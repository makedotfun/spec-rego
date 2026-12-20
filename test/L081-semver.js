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
const fails = (expr, code, message) => {
  assert.throws(() => rego({ query: `x := ${expr}`, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('is_valid accepts strict SemVer and refuses the rest without throwing', () => {
  is('semver.is_valid("1.0.0")', 'true');
  is('semver.is_valid("0.0.0")', 'true');
  is('semver.is_valid("1.2.3-0")', 'true');
  is('semver.is_valid("1.2.3-0a")', 'true');
  is('semver.is_valid("1.2.3+01")', 'true');
  is('semver.is_valid("1")', 'false');
  is('semver.is_valid(1)', 'false');
  is('semver.is_valid("01.2.3")', 'false');
  is('semver.is_valid("1.02.3")', 'false');
  is('semver.is_valid("1.2.03")', 'false');
  is('semver.is_valid("1.2.3-01")', 'false');
  is('semver.is_valid("1.2.3-alpha.01")', 'false');
  is('semver.is_valid("1.2.3-")', 'false');
  is('semver.is_valid("1.2.3+")', 'false');
});

test('compare orders by SemVer precedence, build metadata ignored', () => {
  is('semver.compare("1.0.0", "2.0.0")', '-1');
  is('semver.compare("2.0.0", "1.0.0")', '1');
  is('semver.compare("1.0.0", "1.0.0")', '0');
  is('semver.compare("1.2.3-0", "1.2.3-1")', '-1');
  is('semver.compare("1.2.3+01", "1.2.3+2")', '0');
  is('semver.compare("1.0.0-alpha", "1.0.0-alpha.1")', '-1');
  is('semver.compare("1.0.0-alpha.1", "1.0.0-alpha.beta")', '-1');
  is('semver.compare("1.0.0-beta.2", "1.0.0-beta.11")', '-1');
  is('semver.compare("1.0.0-rc.1", "1.0.0")', '-1');
});

test('compare refuses an invalid operand, naming it', () => {
  fails('semver.compare("1", "1.0.0")', 'eval_builtin_error',
    'semver.compare: operand 1: string "1" is not a valid SemVer');
  fails('semver.compare("1.0.0", "1")', 'eval_builtin_error',
    'semver.compare: operand 2: string "1" is not a valid SemVer');
  fails('semver.compare("1.02.3", "1.2.3")', 'eval_builtin_error',
    'semver.compare: operand 1: string "1.02.3" is not a valid SemVer');
});
