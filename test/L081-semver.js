// L081-semver: semver.is_valid, semver.compare (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// probed against the OPA binary and read from OPA's own `internal/semver` source before these were written; the
// Masterminds details (a lowercase `v` prefix, int64 core numbers, no leading zero on a numeric prerelease
// identifier, build metadata ignored by compare) are all covered here. OPA compares a numeric prerelease
// identifier through Go's `strconv.Atoi`, which clamps an overflowing value to the largest int64: when that tie
// is the last word OPA's comparison loop never ends, so no oracle exists for it and this file pins the clamped
// tie (0) instead of the hang.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });

/** The value of the single expression of `query`, or undefined when the query has no row. */
function value(query, extra = {}) {
  const rows = JSON.parse(run(query, extra));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

function strictError(query, message, extra = {}) {
  assert.throws(() => rego({ query, strict: true, ...extra }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('is_valid accepts a strict version, with the optional lowercase v', () => {
  for (const v of [
    '1.2.3',
    'v1.2.3',
    '0.0.0',
    '1.0.0-0',
    '1.0.0-alpha.1',
    '1.0.0-0.3.7',
    '1.0.0-x-y-z.-',
    '1.0.0-alpha+001',
    '1.0.0+21AF26D3-117B344092BD',
    '1.0.0-rc.1+build.1',
    '1.0.0+build.01',
    '1.0.0-0a',
    '1.0.0-00a',
    '1.0.0--',
    '9223372036854775807.0.0',
    '1.0.0-9999999999999999999999',
    '1.2.3+01',
  ]) {
    assert.equal(value(`semver.is_valid(${JSON.stringify(v)})`), true, v);
  }
  assert.equal(
    run('semver.is_valid("1.2.3")'),
    '[{"expressions":[{"text":"semver.is_valid(\\"1.2.3\\")","value":true}]}]',
  );
});

test('is_valid refuses partial versions, leading zeros and bad identifiers', () => {
  for (const v of [
    '1',
    '1.2',
    '1.2.3.4',
    '01.2.3',
    '1.02.3',
    '1.2.03',
    '1.0.0-01',
    '1.0.0-00',
    '1.0.0-',
    '1.0.0-alpha..1',
    '1.0.0+',
    '1.0.0+ ',
    '1.0.0-alpha_1',
    '1.0.0-alpha_beta',
    'V1.2.3',
    'vv1.2.3',
    '',
    ' 1.2.3',
    '1.2.3 ',
    '1.2.3\n',
    '1.0.0-α',
    '1.0.0+α',
    '1.0.0-alpha.01',
    '1.0.0-a..b',
    '18446744073709551615.0.0',
    '9223372036854775808.0.0',
    '999999999999999999999.0.0',
    '1.9223372036854775808.0',
    '1.0.9223372036854775808',
  ]) {
    assert.equal(value(`semver.is_valid(${JSON.stringify(v)})`), false, v);
  }
});

test('is_valid of a non-string is false, never an error', () => {
  for (const [input, label] of [
    ['{"x":123}', 'number'],
    ['{"x":null}', 'null'],
    ['{"x":[1]}', 'array'],
    ['{"x":{"a":1}}', 'object'],
    ['{"x":true}', 'boolean'],
    ['{"x":1.5}', 'decimal'],
  ]) {
    assert.equal(value('semver.is_valid(input.x)', { input }), false, label);
    assert.equal(run('semver.is_valid(input.x)', { input, strict: true }), run('semver.is_valid(input.x)', { input }), label);
  }
});

test('compare returns -1, 0 or 1, never a difference', () => {
  const cases = [
    ['1.0.0', '2.0.0', -1],
    ['2.0.0', '1.0.0', 1],
    ['1.0.0', '1.0.0', 0],
    ['10.0.0', '9.0.0', 1],
    ['1.10.0', '1.9.0', 1],
    ['1.0.0', '1.0.1', -1],
    ['9223372036854775807.0.0', '9223372036854775806.0.0', 1],
    ['9223372036854775807.0.0', '9223372036854775807.0.0', 0],
  ];
  for (const [a, b, want] of cases) {
    assert.equal(value(`semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`), want, `${a} vs ${b}`);
  }
  assert.equal(
    run('x := semver.compare("1.0.0", "2.0.0")'),
    '[{"bindings":{"x":-1},"expressions":[{"text":"x := semver.compare(\\"1.0.0\\", \\"2.0.0\\")","value":true}]}]',
  );
});

test('compare follows the semver precedence chain', () => {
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
    assert.equal(value(`semver.compare(${JSON.stringify(chain[i])}, ${JSON.stringify(chain[i + 1])})`), -1, chain[i]);
    assert.equal(value(`semver.compare(${JSON.stringify(chain[i + 1])}, ${JSON.stringify(chain[i])})`), 1, chain[i + 1]);
  }
  assert.equal(value('semver.compare("1.0.0-alpha", "1.0.0")'), -1);
  assert.equal(value('semver.compare("1.0.0", "1.0.0-alpha")'), 1);
  assert.equal(value('semver.compare("1.0.0-1.2", "1.0.0-1")'), 1);
  assert.equal(value('semver.compare("1.0.0-1", "1.0.0-alpha")'), -1);
  assert.equal(value('semver.compare("1.0.0-2", "1.0.0-10")'), -1);
  assert.equal(value('semver.compare("1.0.0-alpha", "1.0.0-ALPHA")'), 1);
  assert.equal(value('semver.compare("1.0.0-ALPHA", "1.0.0-alpha")'), -1);
  assert.equal(value('semver.compare("1.0.0-Z", "1.0.0-a")'), -1);
  assert.equal(value('semver.compare("1.0.0-z", "1.0.0-a")'), 1);
  assert.equal(value('semver.compare("1.0.0-a1", "1.0.0-a.1")'), 1);
  assert.equal(value('semver.compare("1.0.0-a.b", "1.0.0-a")'), 1);
});

test('compare ignores build metadata and the v prefix', () => {
  assert.equal(value('semver.compare("1.0.0+build", "1.0.0")'), 0);
  assert.equal(value('semver.compare("1.0.0+build.1", "1.0.0+build.2")'), 0);
  assert.equal(value('semver.compare("v1.0.0", "1.0.0")'), 0);
  assert.equal(value('semver.compare("1.0.0-alpha+001", "1.0.0-alpha")'), 0);
  assert.equal(value('semver.compare("1.0.0-alpha+001", "1.0.0-alpha.1")'), -1);
});

test('compare of a huge prerelease number clamps to the largest int64, as OPA does', () => {
  assert.equal(value('semver.compare("1.0.0-9999999999999999999999", "1.0.0-1")'), 1);
  assert.equal(value('semver.compare("1.0.0-9999999999999999999999", "1.0.0-9223372036854775806")'), 1);
  assert.equal(value('semver.compare("1.0.0-9223372036854775808", "1.0.0-9223372036854775806")'), 1);
  // One side overflows and the other is the int64 ceiling: OPA reads both as that ceiling, so the first segment
  // ties and the later segments decide.
  assert.equal(value('semver.compare("1.0.0-9999999999999999999999.1", "1.0.0-9223372036854775807.2")'), -1);
  assert.equal(value('semver.compare("1.0.0-9223372036854775808", "1.0.0-9223372036854775807.0")'), -1);
  // Both sides overflow and tie on the last segment: OPA's comparison loop never ends there, so no oracle
  // exists; the clamped tie (0) is pinned here instead of the hang.
  assert.equal(value('semver.compare("1.0.0-9999999999999999999999", "1.0.0-8888888888888888888888")'), 0);
  assert.equal(value('semver.compare("1.0.0-18446744073709551615", "1.0.0-18446744073709551616")'), 0);
  assert.equal(value('semver.compare("1.0.0-10000000000000000000000", "1.0.0-9999999999999999999999")'), 0);
});

test('compare of an invalid version is undefined, unless strict', () => {
  for (const [a, b] of [
    ['bad', '1.0.0'],
    ['1.0.0', 'bad'],
    ['1', '1.0.0'],
    ['1.0.0-00', '1.0.0'],
    ['999999999999999999999.0.0', '1.0.0'],
    ['18446744073709551615.0.0', '18446744073709551616.0.0'],
  ]) {
    assert.equal(run(`semver.compare(${JSON.stringify(a)}, ${JSON.stringify(b)})`), '[]', `${a} vs ${b}`);
  }
  assert.equal(value('semver.compare(input.x, "1.0.0")', { input: '{"x":"bad"}' }), undefined);
});

test('compare of an invalid version is a builtin error in strict mode', () => {
  const builtinError = (query, message, extra = {}) => {
    assert.throws(() => rego({ query, strict: true, ...extra }), (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
      return true;
    });
  };
  builtinError('semver.compare("1", "1.0.0")', 'semver.compare: operand 1: string "1" is not a valid SemVer');
  builtinError('semver.compare("1.0.0", "1")', 'semver.compare: operand 2: string "1" is not a valid SemVer');
  builtinError('semver.compare("1.02.3", "1.2.3")', 'semver.compare: operand 1: string "1.02.3" is not a valid SemVer');
  builtinError('semver.compare("1.2.3", "1.2.3-01")', 'semver.compare: operand 2: string "1.2.3-01" is not a valid SemVer');
  builtinError('semver.compare("1.2.3-", "1.2.3")', 'semver.compare: operand 1: string "1.2.3-" is not a valid SemVer');
  builtinError('semver.compare("bad", "1.0.0")', 'semver.compare: operand 1: string "bad" is not a valid SemVer');
  builtinError('semver.compare(input.x, "1.0.0")', 'semver.compare: operand 1: string "bad" is not a valid SemVer', {
    input: '{"x":"bad"}',
  });
  // The bad string is Go-%q-quoted in the message.
  builtinError('semver.compare("1.2.3\\n", "1.0.0")', 'semver.compare: operand 1: string "1.2.3\\n" is not a valid SemVer');
});

test('compare of a non-string operand is a type error at run time', () => {
  assert.equal(run('semver.compare(input.x, "1.0.0")', { input: '{"x":1}' }), '[]');
  assert.equal(run('semver.compare("1.0.0", input.x)', { input: '{"x":null}' }), '[]');
  strictError('semver.compare(input.x, "1.0.0")', 'semver.compare: operand 1 must be string but got number', {
    input: '{"x":1}',
  });
  strictError('semver.compare("1.0.0", input.x)', 'semver.compare: operand 2 must be string but got null', {
    input: '{"x":null}',
  });
  strictError('semver.compare(input.x, "1.0.0")', 'semver.compare: operand 1 must be string but got array', {
    input: '{"x":[1]}',
  });
});

test('semver works inside a rule', () => {
  const modules = ['package t\np := semver.compare("1.0.0", "2.0.0")\nq := semver.is_valid("v2.0.0-rc.1")'];
  assert.equal(value('data.t.p', { modules }), -1);
  assert.equal(value('data.t.q', { modules }), true);
});
