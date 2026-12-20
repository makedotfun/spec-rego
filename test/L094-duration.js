// L094-duration: time.parse_duration_ns, OPA v1.23.0's parseExtendedDuration over Go's time.ParseDuration
// (DESIGN.md "Leaves"). Expected outcomes are OPA's: the d/w/y rewrite through float64 hours included.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const parse = (s) => rego({ query: 'x := time.parse_duration_ns(input)', input: JSON.stringify(s) });
const ns = (s, expected) => assert.ok(
  parse(s).includes(`"x":${expected}`),
  `${JSON.stringify(s)} should be ${expected}, got ${parse(s)}`,
);
const fails = (s, message) => assert.throws(
  () => rego({ query: 'x := time.parse_duration_ns(input)', input: JSON.stringify(s), strict: true }),
  (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_builtin_error', `time.parse_duration_ns: ${message}`]);
    return true;
  },
);
const invalid = (s) => fails(s, `time: invalid duration ${JSON.stringify(s)}`);

test('every unit, both micro signs', () => {
  ns('1ns', '1');
  ns('1us', '1000');
  ns('1\u00b5s', '1000');
  ns('1\u03bcs', '1000');
  ns('1ms', '1000000');
  ns('1s', '1000000000');
  ns('1m', '60000000000');
  ns('1h', '3600000000000');
  ns('1d', '86400000000000');
  ns('1w', '604800000000000');
  ns('1y', '31536000000000000');
  ns('100ms', '100000000');
  ns('1d200\u00b5s', '86400000200000');
});

test('compound, fractional, signed, zero', () => {
  ns('1h30m', '5400000000000');
  ns('1.5h', '5400000000000');
  ns('1d2h', '93600000000000');
  ns('2h1d', '93600000000000');
  ns('1d2h30m', '95400000000000');
  ns('2w3d', '1468800000000000');
  ns('1.5d', '129600000000000');
  ns('0.5w', '302400000000000');
  ns('.5d', '43200000000000');
  ns('1.d', '86400000000000');
  ns('0.1d', '8640000000000');
  ns('-1h', '-3600000000000');
  ns('-1d2h', '-93600000000000');
  ns('+1d', '86400000000000');
  ns('0', '0');
  ns('-0', '0');
  ns('+0', '0');
  ns('0d', '0');
  ns('0w', '0');
  ns('0y', '0');
  ns('0s', '0');
  ns('.0s', '0');
  ns('.5s', '500000000');
  ns('1.s', '1000000000');
  ns('1.2s.3s', '1500000000');
});

test('fraction truncation is Go float64 arithmetic', () => {
  ns('2.5ns', '2');
  ns('1.5ns', '1');
  ns('1.000000001s', '1000000001');
  ns('0.0000000001s', '0');
  ns('0.123456789012345678901234567890s', '123456789');
});

test('the int64 boundary', () => {
  ns('9223372036854775807ns', '9223372036854775807');
  ns('-9223372036854775807ns', '-9223372036854775807');
  ns('2562047h47m16.854775807s', '9223372036854775807');
  ns('292y', '9208512000000000000');
  invalid('9223372036854775808ns');
  invalid('-9223372036854775808ns');
  invalid('9223372036854775807ns1ns');
  invalid('9223372036854775809ns');
  invalid('293y');
  invalid('99999999999d');
  invalid('99999999999w');
  invalid('99999999999y');
});

test('Go errors, quoted Go time\'s way', () => {
  invalid('');
  invalid('-');
  invalid('badinput');
  invalid('.s');
  invalid('--1h');
  invalid(' 1h');
  fails('1', 'time: missing unit in duration "1"');
  fails('00', 'time: missing unit in duration "00"');
  fails('1.2.3s', 'time: missing unit in duration "1.2.3s"');
  fails('1x', 'time: unknown unit "x" in duration "1x"');
  fails('1D', 'time: unknown unit "D" in duration "1D"');
  fails('1h ', 'time: unknown unit "h " in duration "1h "');
  fails('1\u00b5x', 'time: unknown unit "\\xc2\\xb5x" in duration "1\\xc2\\xb5x"');
  fails('1"', 'time: unknown unit """ in duration "1""');
});

test('the extended grammar and its %q errors', () => {
  invalid('badinputd');
  invalid('abcw');
  invalid('xyz.y');
  invalid('d');
  invalid('1d2');
  invalid('1.2.3d');
  invalid('..d');
  invalid('.d');
  invalid('1\u03bcs1d');
  fails('1d2x', 'time: unknown unit "x" in duration "1d2x"');
  fails('1x1d', 'time: unknown unit "x" in duration "1x1d"');
  fails('1e3d', 'time: unknown unit "e" in duration "1e3d"');
  fails('1"d', 'time: invalid duration "1\\"d"');
  invalid(`${'1'}${'0'.repeat(400)}d`);
  ns(`0.${'0'.repeat(400)}1d`, '0');
});

test('operand type, undefined when not strict, output argument', () => {
  assert.throws(
    () => rego({ query: 'x := time.parse_duration_ns(input)', input: '1', strict: true }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error',
        'time.parse_duration_ns: operand 1 must be string but got number']);
      return true;
    },
  );
  assert.equal(parse('1'), '[]');
  assert.equal(
    rego({ modules: ['package test\n\np := ns if {\n\ttime.parse_duration_ns("100ms", ns)\n}\n'], query: 'data.test.p = x' }),
    '[{"bindings":{"x":100000000},"expressions":[{"text":"data.test.p = x","value":true}]}]',
  );
});
