// L080-units: units.parse, units.parse_bytes. Expected outcomes are OPA v1.23.0's:
// units.parse is exact rational arithmetic written plainly for an integer and with
// ten places otherwise, units.parse_bytes is a 64-bit big.Float product truncated to
// an integer, and the shared split, unit checks and exponent bound keep OPA's order
// and messages.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <name>(input)`'s value (numbers exactly as written), or
// undefined when the query is undefined.
const valueOf = (name, arg) => {
  const out = rego({ query: `x := ${name}(input)`, input: JSON.stringify(arg) });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (name, arg, expected) => assert.equal(valueOf(name, arg), expected, `${name}(${arg})`);
// Loose, the call is undefined; strict, it raises this error by code and whole message.
const fails = (name, arg, code, message) => {
  assert.equal(valueOf(name, arg), undefined, `${name}(${arg}) loose`);
  assert.throws(
    () => rego({ query: `x := ${name}(input)`, input: JSON.stringify(arg), strict: true }),
    (err) => {
      assert.equal(err.code, code, `${name}(${arg})`);
      assert.equal(err.message, message, `${name}(${arg})`);
      return true;
    },
  );
};
const builtinFails = (name, arg, message) => fails(name, arg, 'eval_builtin_error', message);

test('units.parse decimal and binary units', () => {
  is('units.parse', '42', '42');
  is('units.parse', '10K', '10000');
  is('units.parse', '10k', '10000');
  is('units.parse', '10KI', '10240');
  is('units.parse', '10kI', '10240');
  is('units.parse', '100M', '100000000');
  is('units.parse', '100mi', '104857600');
  is('units.parse', '100g', '100000000000');
  is('units.parse', '100Gi', '107374182400');
  is('units.parse', '100T', '100000000000000');
  is('units.parse', '100ti', '109951162777600');
  is('units.parse', '100P', '100000000000000000');
  is('units.parse', '100Pi', '112589990684262400');
  is('units.parse', '10E', '10000000000000000000');
  is('units.parse', '10ei', '11529215046068469760');
  is('units.parse', '5E', '5000000000000000000');
  is('units.parse', '1G', '1000000000');
  is('units.parse', '+5K', '5000');
  is('units.parse', '5.K', '5000');
  is('units.parse', '.5K', '500');
  is('units.parse', '2.5e3K', '2500000');
  is('units.parse', '-0K', '0');
  is('units.parse', '"100TI"', '109951162777600');
  is('units.parse', '1"0K', '10000');
});

test('units.parse milli and the ten-place spelling', () => {
  is('units.parse', '500m', '0.5000000000');
  is('units.parse', '100m', '0.1000000000');
  is('units.parse', '1m', '0.0010000000');
  is('units.parse', '-3.5E2m', '-0.3500000000');
  is('units.parse', '1.1Ki', '1126.4000000000');
  is('units.parse', '1e-2', '0.0100000000');
  is('units.parse', '123456789.123456789123K', '123456789123.4567891230');
  // FloatString(10) rounds the last place half away from zero, sign kept at zero.
  is('units.parse', '0.00000000005', '0.0000000001');
  is('units.parse', '0.00000000025', '0.0000000003');
  is('units.parse', '-0.00000000001', '-0.0000000000');
  is('units.parse', '0.99999999999', '1.0000000000');
  is('units.parse', '-0.99999999999', '-1.0000000000');
});

test('units.parse_bytes units and truncation', () => {
  is('units.parse_bytes', '12345', '12345');
  is('units.parse_bytes', '10KB', '10000');
  is('units.parse_bytes', '10KIB', '10240');
  is('units.parse_bytes', '10Kib', '10240');
  is('units.parse_bytes', '200mb', '200000000');
  is('units.parse_bytes', '300GiB', '322122547200');
  is('units.parse_bytes', '100m', '100000000');
  is('units.parse_bytes', '100mi', '104857600');
  is('units.parse_bytes', '10eb', '10000000000000000000');
  is('units.parse_bytes', '10eib', '11529215046068469760');
  is('units.parse_bytes', '1.1KB', '1100');
  is('units.parse_bytes', '1.1KiB', '1126');
  is('units.parse_bytes', '.5KB', '500');
  is('units.parse_bytes', '2.9', '2');
  is('units.parse_bytes', '-2.5', '-2');
  is('units.parse_bytes', '-0.5', '0');
  is('units.parse_bytes', '"100TIB"', '109951162777600');
  is('units.parse_bytes', '1K', '1000');
  is('units.parse_bytes', '1KB', '1000');
});

test('units.parse_bytes reads the amount at 64 bits of precision', () => {
  is('units.parse_bytes', '9007199254740993', '9007199254740993');
  is('units.parse_bytes', '18446744073709551617', '18446744073709551616');
  is('units.parse_bytes', '18446744073709551619', '18446744073709551620');
  // Spelled with 56 fraction zeros the same amount goes through Go's rounded power
  // of five and lands on the other side of the halfway point.
  is('units.parse_bytes', `18446744073709551617.${'0'.repeat(56)}`, '18446744073709551618');
});

test('the exponent bound', () => {
  is('units.parse', '0e999999', '0');
  is('units.parse_bytes', '0.0e-999999', '0');
  is('units.parse', '1e000001K', '10000');
  is('units.parse', '6e-30104', '0.0000000000');
  is('units.parse_bytes', '1e-30000', '0');
  assert.equal(valueOf('units.parse', '1e30102').length, 30103);
  assert.equal(valueOf('units.parse_bytes', '1e30000KB').length, 30004);
  is('units.parse', `1.${'0'.repeat(40000)}`, '1');
  for (const name of ['units.parse', 'units.parse_bytes']) {
    builtinFails(name, '1e999999', `${name}: exponent too large`);
    builtinFails(name, '1e-999999', `${name}: exponent too large`);
    builtinFails(name, '1e0000001', `${name}: exponent too large`);
    builtinFails(name, '1e30103', `${name}: exponent too large`);
    builtinFails(name, '5e-30104', `${name}: exponent too large`);
    builtinFails(name, `1${'0'.repeat(40000)}`, `${name}: exponent too large`);
    builtinFails(name, 'e9999999', `${name}: exponent too large`);
  }
  builtinFails('units.parse_bytes', '1e999999KB', 'units.parse_bytes: exponent too large');
  builtinFails('units.parse', '1e999999K', 'units.parse: exponent too large');
});

test('no amount, spaces, unknown units and bad amounts, in that order', () => {
  builtinFails('units.parse', '', 'units.parse: no amount provided');
  builtinFails('units.parse', 'G', 'units.parse: no amount provided');
  builtinFails('units.parse', 'foo', 'units.parse: no amount provided');
  builtinFails('units.parse', '\t1K', 'units.parse: no amount provided');
  builtinFails('units.parse_bytes', '', 'units.parse_bytes: no byte amount provided');
  builtinFails('units.parse_bytes', 'GB', 'units.parse_bytes: no byte amount provided');
  builtinFails('units.parse', '100 k', 'units.parse: spaces not allowed in resource strings');
  builtinFails('units.parse_bytes', ' 327MiB ',
    'units.parse_bytes: spaces not allowed in resource strings');
  builtinFails('units.parse', '1kb', 'units.parse: unit kb not recognized');
  builtinFails('units.parse', '1KB', 'units.parse: unit Kb not recognized');
  builtinFails('units.parse', '1b', 'units.parse: unit b not recognized');
  builtinFails('units.parse', '1XYZ', 'units.parse: unit Xyz not recognized');
  builtinFails('units.parse', '1\tK', 'units.parse: unit \tk not recognized');
  builtinFails('units.parse_bytes', '1b', 'units.parse_bytes: byte unit b not recognized');
  builtinFails('units.parse_bytes', '1XYZ', 'units.parse_bytes: byte unit xyz not recognized');
  // The unit is checked before the amount is read as a number.
  builtinFails('units.parse', '0.0.0x', 'units.parse: unit x not recognized');
  builtinFails('units.parse', '0.0.0', 'units.parse: could not parse amount to a number');
  builtinFails('units.parse', '.5.2', 'units.parse: could not parse amount to a number');
  builtinFails('units.parse', '+K', 'units.parse: could not parse amount to a number');
  builtinFails('units.parse', 'e5', 'units.parse: could not parse amount to a number');
  builtinFails('units.parse', '1e+K', 'units.parse: could not parse amount to a number');
  builtinFails('units.parse_bytes', '0.0.0',
    'units.parse_bytes: could not parse byte amount to a number');
});

test('a non-string operand is a type error', () => {
  for (const name of ['units.parse', 'units.parse_bytes']) {
    fails(name, 1, 'eval_type_error', `${name}: operand 1 must be string but got number`);
    fails(name, true, 'eval_type_error', `${name}: operand 1 must be string but got boolean`);
    fails(name, null, 'eval_type_error', `${name}: operand 1 must be string but got null`);
    fails(name, [1], 'eval_type_error', `${name}: operand 1 must be string but got array`);
    fails(name, { a: 1 }, 'eval_type_error', `${name}: operand 1 must be string but got object`);
  }
});
