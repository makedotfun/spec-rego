// L094-duration: OPA v1.23.0 time.parse_duration_ns through the public evaluator.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego, RegoError } from '../src/index.js';

const query = 'time.parse_duration_ns(input)';
const run = (value, strict) => rego({ query, input: JSON.stringify(value), strict });

// Compare the result text directly: parsing a JSON number can lose nanoseconds.
function check(value, expected) {
  assert.equal(run(value, true), `[{"expressions":[{"text":"${query}","value":${expected}}]}]`, value);
}

function fails(value, message, code = 'eval_builtin_error') {
  assert.equal(run(value, false), '[]', String(value));
  assert.throws(() => run(value, true), (err) => {
    assert.ok(err instanceof RegoError);
    assert.deepEqual(err.errors, [{ code, message: 'time.parse_duration_ns: ' + message }]);
    return true;
  });
}

test('plain zero, optional sign and repeated or unordered units', () => {
  for (const value of ['0', '+0', '-0', '00ns', '-0.0s']) check(value, 0);
  check('1h2m3s4ms5us6ns', 3723004005006);
  check('+002s1m3s', 65000000000);
  check('-1h30m', -5400000000000);
  check('1us2µs3μs', 6000);
  check('5.s.5s', 5500000000);
});

test('fractions use Go precision and truncate towards zero per segment', () => {
  check('.9ns.9ns', 0);
  check('-.0000000019s', -1);
  check('0.1234567899s', 123456789);
  check('.3333333333333333333h', 1200000000000);
  check('0.830103483285477580700h', 2988372539827);
  check('1.' + '0'.repeat(500) + '1s', 1000000000);
});

test('OPA converts days, weeks and 365-day years to hours, including fractions', () => {
  check('1y', 31536000000000000n);
  check('1w1d2h30m', 700200000000000);
  check('-1.5d30m', -131400000000000);
  check('+.5w', 302400000000000);
  check('1d1ms1µs', 86400001001000);
  check('0.000000001d', 86400);
  check('0.000000000001d', 86);
});

test('int64 boundaries and integers beyond JS safe precision remain exact', () => {
  check('9007199254740993ns', 9007199254740993n);
  for (const s of ['9223372036854775807ns', '9223372036854775.807us', '2562047h47m16.854775807s']) {
    check(s, 9223372036854775807n);
  }
  for (const s of ['-9223372036854775808ns', '-9223372036s854ms775us808ns', '-2562047h47m16.854775808s']) {
    check(s, -9223372036854775808n);
  }
});

test('overflow of an integer, a scaled segment or the sum is invalid', () => {
  for (const s of [
    '9223372036854775808ns', '-9223372036854775809ns', '9223372036854775807ns2ns',
    '2562047h47m16.854775808s', '9223372036854775.809us', '2562048h', '293y', '9'.repeat(100) + 'ms',
  ]) fails(s, `time: invalid duration "${s}"`);
});

test('invalid syntax and extended-unit grammar report the original input', () => {
  for (const s of ['', '-', '+', '.', '.s', 's', '--1s', ' 1s', '1day', '1.2.3d', '1d2', '1d1μs', '1w-1h']) {
    fails(s, `time: invalid duration "${s}"`);
  }
  fails('1w2q', 'time: unknown unit "q" in duration "1w2q"');
});

test('missing and unknown units have distinct Go diagnostics', () => {
  for (const s of ['00', '123', '1h2', '1.2.3s']) fails(s, `time: missing unit in duration "${s}"`);
  fails('2H', 'time: unknown unit "H" in duration "2H"');
  fails('1e3s', 'time: unknown unit "e" in duration "1e3s"');
  fails('1s 2m', 'time: unknown unit "s " in duration "1s 2m"');
  fails('1µ', 'time: unknown unit "\\xc2\\xb5" in duration "1\\xc2\\xb5"');
  fails('1\n', 'time: unknown unit "\\x0a" in duration "1\\x0a"');
});

test('wrong runtime types are operand errors and absent input is undefined', () => {
  for (const [value, type] of [[null, 'null'], [1, 'number'], [true, 'boolean'], [[], 'array'], [{}, 'object']]) {
    fails(value, `operand 1 must be string but got ${type}`, 'eval_type_error');
  }
  assert.equal(rego({ query, strict: true }), '[]');
});

test('the output operand binds the signed nanosecond count', () => {
  const result = rego({ query: 'time.parse_duration_ns("-1h15m", x)' });
  assert.deepEqual(JSON.parse(result).map(row => row.bindings), [{ x: -4500000000000 }]);
});
