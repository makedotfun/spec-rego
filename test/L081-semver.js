// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: its
// internal/semver parse (no 'v' prefix, core numbers in int64 range, pre-release and metadata otherwise unchecked
// text) with the leading-zero and empty-section strictness its conformance cases pin down, and SemVer precedence
// with build metadata ignored.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr, extra = {}) => JSON.parse(rego({ query: `x := ${expr}`, ...extra }))[0].bindings.x;
const valid = (s) => value(`semver.is_valid(${JSON.stringify(s)})`);
const cmp = (a, b) => value(`semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`);

function builtinError(expr, message) {
  assert.throws(() => rego({ query: `x := ${expr}`, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('semver.is_valid: well-formed versions', () => {
  for (const s of [
    '0.0.0', '1.2.3', '10.20.30', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-0.3.7', '1.0.0-x.7.z.92',
    '1.0.0-x-y-z.--', '1.2.3-0', '1.2.3-0a', '1.0.0-alpha+001', '1.0.0+20130313144700',
    '1.0.0-beta+exp.sha.5114f85', '1.2.3+01', '9223372036854775807.0.0',
  ]) assert.equal(valid(s), true, s);
});

test('semver.is_valid: refused versions', () => {
  for (const s of [
    '', '1', '1.2', '1.2.3.4', 'v1.2.3', 'V1.2.3', '01.2.3', '1.02.3', '1.2.03', '00.0.0',
    '1.2.3-01', '1.2.3-alpha.01', '1.2.3-', '1.2.3+', '1.2.3-+meta', '1.2.3-alpha+',
    '-1.2.3', '+1.2.3', '1.-2.3', '1.2.-3', ' 1.2.3', '1.2.3 ', '1.2.x', 'a.b.c', '1..3', '.2.3',
    '9223372036854775808.0.0', '0.9223372036854775808.0', '0.0.9223372036854775808',
  ]) assert.equal(valid(s), false, s);
});

test('semver.is_valid: non-strings are false, never an error', () => {
  for (const expr of ['1', '1.5', 'true', 'null', '[1, 2, 3]', '{"a": 1}', 'set()']) {
    assert.equal(value(`semver.is_valid(${expr})`, { strict: true }), false, expr);
  }
  assert.equal(value('semver.is_valid(input)', { input: '"1.2.3"', strict: true }), true);
});

test('semver.compare: core precedence is numeric', () => {
  assert.equal(cmp('1.0.0', '2.0.0'), -1);
  assert.equal(cmp('2.0.0', '1.0.0'), 1);
  assert.equal(cmp('1.0.0', '1.0.0'), 0);
  assert.equal(cmp('1.9.0', '1.10.0'), -1);
  assert.equal(cmp('1.0.9', '1.0.10'), -1);
  assert.equal(cmp('0.0.0', '0.0.1'), -1);
  assert.equal(cmp('9223372036854775807.0.0', '9223372036854775806.0.0'), 1);
});

test('semver.compare: pre-release precedence, the SemVer chain', () => {
  const chain = [
    '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11',
    '1.0.0-rc.1', '1.0.0',
  ];
  for (let i = 0; i < chain.length; i += 1) {
    assert.equal(cmp(chain[i], chain[i]), 0, chain[i]);
    if (i > 0) {
      assert.equal(cmp(chain[i - 1], chain[i]), -1, `${chain[i - 1]} < ${chain[i]}`);
      assert.equal(cmp(chain[i], chain[i - 1]), 1, `${chain[i]} > ${chain[i - 1]}`);
    }
  }
  assert.equal(cmp('1.2.3-0', '1.2.3-1'), -1);
  assert.equal(cmp('1.2.3-2', '1.2.3-10'), -1);
  // Numeric identifiers rank below non-numeric ones, and text compares in ASCII order, case included.
  assert.equal(cmp('1.2.3-1', '1.2.3-alpha'), -1);
  assert.equal(cmp('1.2.3-Z', '1.2.3-a'), -1);
  assert.equal(cmp('1.2.3-rc.1', '1.2.3-rc.1.0'), -1);
});

test('semver.compare: build metadata is ignored', () => {
  assert.equal(cmp('1.2.3+01', '1.2.3+2'), 0);
  assert.equal(cmp('1.2.3+build.1', '1.2.3'), 0);
  assert.equal(cmp('1.2.3-alpha+001', '1.2.3-alpha+999'), 0);
  assert.equal(cmp('1.2.3-alpha+build', '1.2.3-alpha.1'), -1);
});

test('semver.compare: invalid operands, in operand order', () => {
  builtinError('semver.compare("1", "1.0.0")', 'semver.compare: operand 1: string "1" is not a valid SemVer');
  builtinError('semver.compare("1.0.0", "1")', 'semver.compare: operand 2: string "1" is not a valid SemVer');
  builtinError('semver.compare("1.02.3", "1.2.3")',
    'semver.compare: operand 1: string "1.02.3" is not a valid SemVer');
  builtinError('semver.compare("1.2.3", "1.2.3-01")',
    'semver.compare: operand 2: string "1.2.3-01" is not a valid SemVer');
  builtinError('semver.compare("v1.2.3", "also bad")',
    'semver.compare: operand 1: string "v1.2.3" is not a valid SemVer');
  // The refused string is Go-quoted.
  builtinError('semver.compare("1.2.3\\n", "1.2.3")',
    'semver.compare: operand 1: string "1.2.3\\n" is not a valid SemVer');
  // Not strict, a builtin error only leaves the call undefined.
  assert.equal(rego({ query: 'x := semver.compare("1", "1.0.0")' }), '[]');
});

test('semver.compare: operand types', () => {
  // Through input, so the values reach the builtin instead of the type checker refusing the literal.
  for (const [expr, input, message] of [
    ['semver.compare(input, "1.0.0")', '1', 'semver.compare: operand 1 must be string but got number'],
    ['semver.compare("1.0.0", input)', 'true', 'semver.compare: operand 2 must be string but got boolean'],
    ['semver.compare(input, "1.0.0")', 'null', 'semver.compare: operand 1 must be string but got null'],
  ]) {
    assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
      return true;
    });
  }
  assert.deepEqual(JSON.parse(rego({ query: 'semver.compare("1.0.0", "2.0.0", x)' }))[0].bindings, { x: -1 });
  assert.deepEqual(JSON.parse(rego({ query: 'semver.is_valid("1.0.0", x)' }))[0].bindings, { x: true });
});
