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

test('units.parse: SI and binary factors, milli against mega', () => {
  is('units.parse("500m")', '0.5000000000');
  is('units.parse("0.0005K")', '0.5000000000');
  is('units.parse("2M")', '2000000');
  is('units.parse("2Mi")', '2097152');
  is('units.parse("1.5Ki")', '1536');
  is('units.parse("10")', '10');
  is('units.parse("-3g")', '-3000000000');
  is('units.parse("1e3KB")', undefined); // KB is not a units.parse unit; undefined without strict errors
});

test('units.parse: ten digits after the point', () => {
  is('units.parse("1m")', '0.0010000000');
  is('units.parse("0.1m")', '0.0001000000');
  is('units.parse("123456789m")', '123456.7890000000');
});

test('units.parse_bytes: decimal and binary byte factors', () => {
  is('units.parse_bytes("1KB")', '1000');
  is('units.parse_bytes("1KiB")', '1024');
  is('units.parse_bytes("2MiB")', '2097152');
  is('units.parse_bytes("1.1KiB")', '1126');
  is('units.parse_bytes("100k")', '100000');
  is('units.parse_bytes("10e")', '10000000000000000000');
  is('units.parse_bytes("\\"100TIB\\"")', '109951162777600');
  is('units.parse_bytes("1e3KB")', '1000000');
  is('units.parse_bytes(".5KB")', '500');
});

test('errors, in OPA words', () => {
  fails('units.parse("")', 'eval_builtin_error', 'units.parse: no amount provided');
  fails('units.parse("foo")', 'eval_builtin_error', 'units.parse: no amount provided');
  fails('units.parse("1 foo")', 'eval_builtin_error', 'units.parse: spaces not allowed in resource strings');
  fails('units.parse("1foo")', 'eval_builtin_error', 'units.parse: unit foo not recognized');
  fails('units.parse("0.0.0")', 'eval_builtin_error', 'units.parse: could not parse amount to a number');
  fails('units.parse_bytes("")', 'eval_builtin_error', 'units.parse_bytes: no byte amount provided');
  fails('units.parse_bytes("100 kb")', 'eval_builtin_error',
    'units.parse_bytes: spaces not allowed in resource strings');
  fails('units.parse_bytes("1foo")', 'eval_builtin_error', 'units.parse_bytes: byte unit foo not recognized');
  fails('units.parse_bytes("1e999999")', 'eval_builtin_error', 'units.parse_bytes: exponent too large');
  fails('units.parse(input)', 'eval_type_error', 'units.parse: operand 1 must be string but got number', '1');
  fails('units.parse_bytes(input)', 'eval_type_error',
    'units.parse_bytes: operand 1 must be string but got boolean', 'true');
});
