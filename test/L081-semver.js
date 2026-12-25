// L081-semver: OPA v1.23.0 outcomes exercised through the public Rego API.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const queryFor = (name, ...values) => `x := semver.${name}(${values.map((value) => JSON.stringify(value)).join(', ')})`;
const valueOf = (name, ...values) =>
  JSON.parse(rego({ query: queryFor(name, ...values), strict: true }))[0].bindings.x;

test('accepts exactly three numeric components, optional v, and valid identifiers', () => {
  const valid = ['0.0.0', 'v1.2.3-rc.2+vendor.007', '1.2.3--', '1.2.3-01a', '9223372036854775807.0.0'];
  const invalid = ['V1.2.3', '1.2', '1.02.3', '1.2.3-01', '1.2.3-', '1.2.3+foo..bar',
    '1.2.3+foo_bar', '1.2.3\n', '9223372036854775808.0.0', 42, null, ['1.2.3']];
  for (const v of valid) assert.equal(valueOf('is_valid', v), true, JSON.stringify(v));
  for (const v of invalid) assert.equal(valueOf('is_valid', v), false, JSON.stringify(v));
});

test('orders core versions and prereleases without rounding or using build metadata', () => {
  const ranked = ['0.1.0', '1.0.0-1', '1.0.0-2', '1.0.0-10', '1.0.0-A', '1.0.0-a',
    '1.0.0-a.1', '1.0.0-a.2', '1.0.0', '1.0.2', '1.0.10', '9007199254740992.0.0', '9007199254740993.0.0'];
  for (let i = 1; i < ranked.length; i++) {
    assert.equal(valueOf('compare', ranked[i - 1], ranked[i]), -1);
    assert.equal(valueOf('compare', ranked[i], ranked[i - 1]), 1);
  }
  assert.equal(valueOf('compare', 'v1.0.0+build.1', '1.0.0+build.99'), 0);
});

test('invalid comparisons are undefined by default and preserve the exact strict error', () => {
  const second = queryFor('compare', '1.0.0', 'bad\n');
  assert.deepEqual(JSON.parse(rego({ query: second })), []);
  assert.throws(() => rego({ query: second, strict: true }), {
    code: 'eval_builtin_error',
    message: 'semver.compare: operand 2: string "bad\\n" is not a valid SemVer',
  });
  assert.throws(() => rego({ query: queryFor('compare', 'bad', 'also bad'), strict: true }), {
    code: 'eval_builtin_error',
    message: 'semver.compare: operand 1: string "bad" is not a valid SemVer',
  });
});
