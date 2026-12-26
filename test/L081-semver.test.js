// L081-semver: semver.is_valid, semver.compare. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr, strict = true) => {
  const rows = JSON.parse(rego({ query: `x := ${expr}`, strict }));
  return rows.length === 0 ? undefined : rows[0].bindings.x;
};

const thrown = (expr) => {
  try {
    value(expr);
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return null;
};

test('semver.is_valid reads a leading v, metadata and pre-release by SemVer 2.0.0', () => {
  assert.equal(value('semver.is_valid("1.0.0")'), true);
  assert.equal(value('semver.is_valid("v1.2.3")'), true);
  assert.equal(value('semver.is_valid("V1.2.3")'), false);
  assert.equal(value('semver.is_valid("1.2.3+01")'), true);
  assert.equal(value('semver.is_valid("1.2.3-0")'), true);
  assert.equal(value('semver.is_valid("1.2.3-0a")'), true);
  assert.equal(value('semver.is_valid("1.2.3-01")'), false);
  assert.equal(value('semver.is_valid("1.2.3-alpha.01")'), false);
  assert.equal(value('semver.is_valid("1.2.3-")'), false);
  assert.equal(value('semver.is_valid("1.2.3+")'), false);
  assert.equal(value('semver.is_valid("1.2.3-+build")'), false);
  assert.equal(value('semver.is_valid("01.2.3")'), false);
  assert.equal(value('semver.is_valid("1.02.3")'), false);
  assert.equal(value('semver.is_valid("1.2.03")'), false);
  assert.equal(value('semver.is_valid("1.2.3+a-b")'), true);
  assert.equal(value('semver.is_valid("1.2.3+a+b")'), false);
  assert.equal(value('semver.is_valid("9223372036854775807.0.0")'), true);
  assert.equal(value('semver.is_valid("9223372036854775808.0.0")'), false);
});

test('semver.is_valid answers false for a non-string instead of erroring', () => {
  assert.equal(value('semver.is_valid(1)'), false);
  assert.equal(value('semver.is_valid(null)'), false);
  assert.equal(value('semver.is_valid(["1.0.0"])'), false);
  assert.equal(value('semver.is_valid({})'), false);
});

test('semver.compare orders by core, then pre-release, ignoring metadata', () => {
  assert.equal(value('semver.compare("1.0.0", "2.0.0")'), -1);
  assert.equal(value('semver.compare("2.0.0", "1.0.0")'), 1);
  assert.equal(value('semver.compare("1.0.0", "1.0.0")'), 0);
  assert.equal(value('semver.compare("v1.2.3", "1.2.3")'), 0);
  assert.equal(value('semver.compare("1.2.3+01", "1.2.3+2")'), 0);
  assert.equal(value('semver.compare("1.2.3-0", "1.2.3-1")'), -1);
  assert.equal(value('semver.compare("1.0.0-alpha", "1.0.0-alpha.1")'), -1);
  assert.equal(value('semver.compare("1.0.0-alpha.1", "1.0.0-alpha.beta")'), -1);
  assert.equal(value('semver.compare("1.0.0-alpha.beta", "1.0.0-beta")'), -1);
  assert.equal(value('semver.compare("1.0.0-beta.2", "1.0.0-beta.11")'), -1);
  assert.equal(value('semver.compare("1.0.0-rc.1", "1.0.0")'), -1);
  assert.equal(value('semver.compare("1.0.0-1", "1.0.0-alpha")'), -1);
  assert.equal(value('semver.compare("1.0.0-alpha", "1.0.0-1")'), 1);
  assert.equal(value('semver.compare("1.2.3-5-foo", "1.2.3-5-Foo")'), 1);
  assert.equal(value('semver.compare("1.2.3-a.b", "1.2.3-a")'), 1);
  assert.equal(value('semver.compare("1.2.3-a.10", "1.2.3-a.5")'), 1);
});

test('numeric pre-release identifiers clamp past int64 as Go Atoi does', () => {
  assert.equal(value('semver.compare("1.0.0-9223372036854775808", "1.0.0-9223372036854775807")'), 0);
  assert.equal(value('semver.compare("1.0.0-9223372036854775807", "1.0.0-9223372036854775806")'), 1);
  assert.equal(value('semver.compare("1.0.0-99999999999999999999999", "1.0.0-9223372036854775809")'), 0);
});

test('semver.compare reports invalid versions in OPA words, and is undefined when not strict', () => {
  assert.equal(thrown('semver.compare("1", "1.0.0")'), 'eval_builtin_error: semver.compare: operand 1: string "1" is not a valid SemVer');
  assert.equal(thrown('semver.compare("1.0.0", "1")'), 'eval_builtin_error: semver.compare: operand 2: string "1" is not a valid SemVer');
  assert.equal(
    thrown('semver.compare("1.02.3", "1.2.3")'),
    'eval_builtin_error: semver.compare: operand 1: string "1.02.3" is not a valid SemVer',
  );
  assert.equal(
    thrown('semver.compare("1.2.3", "1.2.3-01")'),
    'eval_builtin_error: semver.compare: operand 2: string "1.2.3-01" is not a valid SemVer',
  );
  assert.equal(thrown('semver.compare("1.2.3-é", "1.0.0")'), 'eval_builtin_error: semver.compare: operand 1: string "1.2.3-é" is not a valid SemVer');
  assert.equal(value('semver.compare("1", "1.0.0")', false), undefined);
});

test('semver.compare checks both operands are strings before it parses either', () => {
  const err = (input) => {
    try {
      JSON.parse(rego({ query: 'x := semver.compare(input.a, input.b)', input: JSON.stringify(input), strict: true }));
    } catch (e) {
      return `${e.code}: ${e.message}`;
    }
    return null;
  };
  assert.equal(err({ a: 1, b: '1.0.0' }), 'eval_type_error: semver.compare: operand 1 must be string but got number');
  assert.equal(err({ a: '1', b: 2 }), 'eval_type_error: semver.compare: operand 2 must be string but got number');
  assert.equal(err({ a: '1.0.0', b: null }), 'eval_type_error: semver.compare: operand 2 must be string but got null');
});
