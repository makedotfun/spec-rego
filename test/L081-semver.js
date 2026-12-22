// L081-semver: exercise OPA v1.23.0's semver builtins through the public evaluator.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego, RegoError } from '../src/index.js';

const valid = 'semver.is_valid(input)';
const compare = 'semver.compare(input.a, input.b)';

function check(query, input, value) {
  const actual = rego({ query, input: JSON.stringify(input), strict: true });
  assert.equal(actual, JSON.stringify([{ expressions: [{ text: query, value }] }]), JSON.stringify(input));
}

test('is_valid accepts exactly three components, an optional v and SemVer identifiers', () => {
  for (const s of [
    '0.0.0', 'v1.2.3', '1.2.3-0', '1.2.3--', '1.0.0-00beta.3-7+001.a-b',
    'v1.2.3+00', '1.0.0-9223372036854775808', '9223372036854775807.0.0',
  ]) check(valid, s, true);
});

test('is_valid rejects bad components, trailing whitespace and empty or malformed identifiers', () => {
  for (const s of [
    '', 'v', '1', '1.2', '1.2.3.4', 'V1.2.3', 'vv1.2.3', ' 1.2.3', '1.2.3\n', '1.2.3-rc\n',
    '01.0.0', '0.01.0', '0.0.01', '-1.2.3', '1.+2.3', '1.2.', '1..3', '.2.3', '1e2.2.3',
    '1.2.3-', '1.2.3+', '1.2.3-+b', '1.2.3-a..b', '1.2.3-.a', '1.2.3-a.', '1.2.3-a.01',
    '1.2.3-00', '1.2.3-α', '1.2.3+b_c', '1.2.3+x+y', '1.2.3+..', '1.2.3+a.', '１.2.3',
    '9223372036854775808.0.0', '0.9223372036854775808.0', '0.0.9223372036854775808',
  ]) check(valid, s, false);
});

test('is_valid returns false for defined non-strings even in strict mode', () => {
  for (const input of [null, false, 42, [], {}]) check(valid, input, false);
  assert.equal(rego({ query: valid, strict: true }), '[]');
});

test('compare orders the SemVer precedence chain in both directions', () => {
  const versions = [
    '1.0.0-1', '1.0.0-A', '1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta',
    '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.1',
    '1.0.10', '1.1.0', '2.0.0-rc', '10.0.0', '9007199254740992.0.0', '9007199254740993.0.0',
  ];
  for (let i = 1; i < versions.length; i++) {
    const a = versions[i - 1];
    const b = versions[i];
    check(compare, { a, b }, -1);
    check(compare, { a: b, b: a }, 1);
  }
});

test('compare ignores v and build metadata, and keeps numeric prerelease precision', () => {
  check(compare, { a: '1.0.0', b: '1.0.0' }, 0);
  check(compare, { a: 'v1.2.3-rc.1+x', b: '1.2.3-rc.1+00' }, 0);
  check(compare, { a: '1.2.3+z', b: '1.2.3' }, 0);
  check(compare, { a: '1.0.0-9007199254740992', b: '1.0.0-9007199254740993' }, -1);
  check(compare, { a: '1.0.0-9223372036854775808.a', b: '1.0.0-9223372036854775807.b' }, -1);
});

function fails(a, b, code, detail) {
  const input = JSON.stringify({ a, b });
  assert.equal(rego({ query: compare, input }), '[]');
  assert.throws(() => rego({ query: compare, input, strict: true }), (err) => {
    assert.ok(err instanceof RegoError);
    assert.deepEqual(err.errors, [{ code, message: 'semver.compare: ' + detail }]);
    return true;
  });
}

test('compare checks both operand types before parsing either version', () => {
  fails(1, false, 'eval_type_error', 'operand 1 must be string but got number');
  fails('bad', null, 'eval_type_error', 'operand 2 must be string but got null');
  fails('1.0.0', [], 'eval_type_error', 'operand 2 must be string but got array');
  assert.equal(rego({ query: compare, input: '{"a":"bad"}', strict: true }), '[]');
});

test('compare reports the first invalid string with its position and Go quoting', () => {
  fails('1.0', 'bad', 'eval_builtin_error', 'operand 1: string "1.0" is not a valid SemVer');
  fails('1.0.0', 'x"\n', 'eval_builtin_error', 'operand 2: string "x\\"\\n" is not a valid SemVer');
});
