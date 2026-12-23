// L080-units: units.parse, units.parse_bytes. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value (numbers exactly as written), or undefined when the query is undefined.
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

test('units.parse: decimal and binary units, m apart from M', () => {
  is('units.parse("500m")', '0.5000000000');
  is('units.parse("0.0005K")', '0.5000000000');
  is('units.parse("0.0000005M")', '0.5000000000');
  is('units.parse("100m")', '0.1000000000');
  is('units.parse("100M")', '100000000');
  is('units.parse("10KI")', '10240');
  is('units.parse("10kI")', '10240');
  is('units.parse("2Mi")', '2097152');
  is('units.parse("128Gi")', '137438953472');
  is('units.parse("10e")', '10000000000000000000');
  is('units.parse("1G")', '1000000000');
  is('units.parse("\\"100TI\\"")', '109951162777600');
});

test('units.parse: exact rational, ten decimal places, milli through float64', () => {
  is('units.parse("1.1Ki")', '1126.4000000000');
  is('units.parse("1000m")', '1.0000000000');
  is('units.parse("-3.5E2m")', '-0.3500000000');
  is('units.parse("5e-11")', '0.0000000001');
  is('units.parse("-4e-11")', '-0.0000000000');
  is('units.parse("1.23456789015")', '1.2345678902');
  is('units.parse("2.5e3K")', '2500000');
  is('units.parse("7.8E-1")', '0.7800000000');
  is('units.parse("5.e3")', '5000');
  is('units.parse("0e999999")', '0');
});

test('units.parse_bytes: byte units, case folded, b optional', () => {
  is('units.parse_bytes("1KB")', '1000');
  is('units.parse_bytes("10KIB")', '10240');
  is('units.parse_bytes("10Kib")', '10240');
  is('units.parse_bytes("2MiB")', '2097152');
  is('units.parse_bytes("2Mi")', '2097152');
  is('units.parse_bytes("100m")', '100000000');
  is('units.parse_bytes("10eib")', '11529215046068469760');
  is('units.parse_bytes("\\"100TIB\\"")', '109951162777600');
  is('units.parse_bytes("3.2E2MiB")', '335544320');
  is('units.parse_bytes("1e-2KB")', '10');
});

test('units.parse_bytes: 64-bit rounding, then truncation toward zero', () => {
  is('units.parse_bytes("1.1KiB")', '1126');
  is('units.parse_bytes("0.001mb")', '999');
  is('units.parse_bytes("-0.001mb")', '-999');
  is('units.parse_bytes("9999999999.99999999995")', '10000000000');
  is('units.parse_bytes("2.5")', '2');
  is('units.parse_bytes("-2.5")', '-2');
  is('units.parse_bytes(".5KB")', '500');
});

test('failures, in OPA order and words', () => {
  fails('units.parse("")', 'eval_builtin_error', 'units.parse: no amount provided');
  fails('units.parse("foo")', 'eval_builtin_error', 'units.parse: no amount provided');
  fails('units.parse_bytes("GB")', 'eval_builtin_error', 'units.parse_bytes: no byte amount provided');
  fails('units.parse("0.0.0")', 'eval_builtin_error', 'units.parse: could not parse amount to a number');
  fails('units.parse_bytes(".5.2")', 'eval_builtin_error', 'units.parse_bytes: could not parse byte amount to a number');
  fails('units.parse("100 k")', 'eval_builtin_error', 'units.parse: spaces not allowed in resource strings');
  fails('units.parse_bytes(" 327MiB ")', 'eval_builtin_error', 'units.parse_bytes: spaces not allowed in resource strings');
  fails('units.parse("10KB")', 'eval_builtin_error', 'units.parse: unit Kb not recognized');
  fails('units.parse_bytes("10B")', 'eval_builtin_error', 'units.parse_bytes: byte unit b not recognized');
  fails('units.parse("0.0.0foo")', 'eval_builtin_error', 'units.parse: unit foo not recognized');
  fails('units.parse("1e999999")', 'eval_builtin_error', 'units.parse: exponent too large');
  fails('units.parse_bytes("1e-999999KB")', 'eval_builtin_error', 'units.parse_bytes: exponent too large');
  fails('units.parse(input)', 'eval_type_error', 'units.parse: operand 1 must be string but got number', '1');
  fails('units.parse_bytes(input)', 'eval_type_error', 'units.parse_bytes: operand 1 must be string but got null', 'null');
});

test('magnitude bound is on the result, not the spelling', () => {
  is('units.parse("1e30000") > 0', 'true');
  is('units.parse_bytes("1e30000KB") > 0', 'true');
  is('units.parse("1e-30000")', '0.0000000000');
  is('units.parse_bytes("1e-30000")', '0');
  fails('units.parse("1e30103")', 'eval_builtin_error', 'units.parse: exponent too large');
  fails('units.parse_bytes("1e-30104")', 'eval_builtin_error', 'units.parse_bytes: exponent too large');
});
