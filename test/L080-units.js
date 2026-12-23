// L080-units: units.parse, units.parse_bytes. Expected outcomes are OPA v1.23.0's: parse is
// exact rational arithmetic with a float64 milli and ten-decimal rendering of non-integers,
// parse_bytes lower-cases, multiplies in a 64-bit big.Float and truncates toward zero.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});
const value = (query, extra) => bindings(`x := ${query}`, extra).map((row) => row.x);
const raw = (query, extra = {}) => rego({ query: `x := ${query}`, ...extra });
const fails = (query, message, extra = {}) => {
  assert.deepEqual(bindings(`x := ${query}`, extra), [], `${query} loose`);
  assert.throws(
    () => rego({ query: `x := ${query}`, strict: true, ...extra }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'eval_builtin_error', message]);
      return true;
    },
    query,
  );
};

test('units.parse decimal and binary units, m against M', () => {
  assert.deepEqual(value('units.parse("500m")'), [0.5]);
  assert.deepEqual(value('units.parse("0.0005K")'), [0.5]);
  assert.deepEqual(value('units.parse("100M")'), [100000000]);
  assert.deepEqual(value('units.parse("100mi")'), [104857600]);
  assert.deepEqual(value('units.parse("100KI")'), [102400]);
  assert.deepEqual(value('units.parse("10e")'), [10000000000000000000]);
  assert.deepEqual(value('units.parse("10Ei")'), [11529215046068469760]);
  assert.deepEqual(value('units.parse("-3.5E2m")'), [-0.35]);
  assert.deepEqual(value('units.parse("+5K")'), [5000]);
  assert.deepEqual(value('units.parse("5.K")'), [5000]);
  assert.deepEqual(value('units.parse(".5K")'), [500]);
  assert.deepEqual(value('units.parse("5E")'), [5000000000000000000]);
  assert.deepEqual(value('units.parse("5e+3")'), [5000]);
});

test('units.parse number text: integers plain, others ten decimals', () => {
  assert.ok(raw('units.parse("1G")').includes('"x":1000000000'));
  assert.ok(raw('units.parse("1000m")').includes('"x":1.0000000000'));
  assert.ok(raw('units.parse("1.1Ki")').includes('"x":1126.4000000000'));
  assert.ok(raw('units.parse("1e-11")').includes('"x":0.0000000000'));
  assert.ok(raw('units.parse("-1e-11")').includes('"x":-0.0000000000'));
  assert.ok(raw('units.parse("0.99999999995")').includes('"x":1.0000000000'));
  assert.ok(raw('units.parse("2.5e-10")').includes('"x":0.0000000003'));
  assert.deepEqual(value('units.parse("-0")'), [0]);
  assert.deepEqual(value('units.parse("0e999999")'), [0]);
});

test('units.parse_bytes lower-cases, byte suffix optional, truncates', () => {
  assert.deepEqual(value('units.parse_bytes("1KB")'), [1000]);
  assert.deepEqual(value('units.parse_bytes("8kb")'), [8000]);
  assert.deepEqual(value('units.parse_bytes("100m")'), [100000000]);
  assert.deepEqual(value('units.parse_bytes("2Mi")'), [2097152]);
  assert.deepEqual(value('units.parse_bytes("1.1KiB")'), [1126]);
  assert.deepEqual(value('units.parse_bytes("-1.1KiB")'), [-1126]);
  assert.deepEqual(value('units.parse_bytes("0.5")'), [0]);
  assert.deepEqual(value('units.parse_bytes("-0.5")'), [0]);
  assert.deepEqual(value('units.parse_bytes("1e3KB")'), [1000000]);
  assert.deepEqual(value('units.parse_bytes("\\"100TIB\\"")'), [109951162777600]);
});

test('units.parse_bytes multiplies in a 64-bit big.Float, not exactly', () => {
  assert.deepEqual(value('units.parse_bytes("0.001mb")'), [999]);
  assert.deepEqual(value('units.parse_bytes("9999999999.99999999995")'), [10000000000]);
});

test('errors: no amount, spaces, unknown unit before malformed amount', () => {
  fails('units.parse("")', 'units.parse: no amount provided');
  fails('units.parse("foo")', 'units.parse: no amount provided');
  fails('units.parse_bytes("GB")', 'units.parse_bytes: no byte amount provided');
  fails('units.parse("100 k")', 'units.parse: spaces not allowed in resource strings');
  fails('units.parse_bytes(" 327MiB ")',
    'units.parse_bytes: spaces not allowed in resource strings');
  fails('units.parse("1X")', 'units.parse: unit X not recognized');
  fails('units.parse("1KB")', 'units.parse: unit Kb not recognized');
  fails('units.parse("1n")', 'units.parse: unit n not recognized');
  fails('units.parse("1u")', 'units.parse: unit u not recognized');
  fails('units.parse_bytes("1b")', 'units.parse_bytes: unit b not recognized');
  fails('units.parse_bytes("1XB")', 'units.parse_bytes: unit xb not recognized');
  fails('units.parse("0.0.0X")', 'units.parse: unit X not recognized');
  fails('units.parse("0.0.0")', 'units.parse: could not parse amount to a number');
  fails('units.parse_bytes(".5.2")',
    'units.parse_bytes: could not parse byte amount to a number');
  fails('units.parse("-K")', 'units.parse: could not parse amount to a number');
  fails('units.parse("5e+")', 'units.parse: unit e+ not recognized');
});

test('magnitude bound: exponent and expanded mantissa, before expansion', () => {
  assert.deepEqual(value('units.parse("1e30000") > 0'), [true]);
  assert.deepEqual(value('units.parse_bytes("1e-30000") >= 0'), [true]);
  assert.deepEqual(value('units.parse(sprintf("1.%040000d", [0]))'), [1]);
  fails('units.parse("1e999999")', 'units.parse: exponent too large');
  fails('units.parse_bytes("1e-999999KB")', 'units.parse_bytes: exponent too large');
  fails('units.parse(sprintf("1%040000d", [0]))', 'units.parse: exponent too large');
  fails('units.parse_bytes("10e10000000EiB")', 'units.parse_bytes: exponent too large');
});

test('a non-string operand is an operand type error', () => {
  for (const input of ['5', 'null', 'true', '[]', '{}']) {
    assert.throws(
      () => rego({ query: 'x := units.parse(input)', input, strict: true }),
      (err) => err.code === 'eval_type_error'
        && err.message.startsWith('units.parse: operand 1 must be string but got '),
      input,
    );
  }
  assert.deepEqual(value('units.parse(input)', { input: '"2Ki"' }), [2048]);
});
