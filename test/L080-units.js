// L080-units: units.parse, units.parse_bytes (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: an
// amount and a suffix, exact decimal value, parse_bytes rounded to the nearest integer, and the builtin
// errors for no amount, a malformed amount, spaces and an exponent past the bound.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The value of `p := <expr>` in a module, strict so a builtin error throws; `input` is a JS value.
const value = (expr, input = {}) => {
  const modules = [`package test\np := ${expr}`];
  const rows = JSON.parse(rego({ modules, query: 'data.test.p = x', input: JSON.stringify(input), strict: true }));
  return rows[0].bindings.x;
};
const parse = (s) => value('units.parse(input.s)', { s });
const bytes = (s) => value('units.parse_bytes(input.s)', { s });
const holds = (expr, input = {}) => value(expr, input) === true;
const fails = (expr, code, message, input = {}) => {
  assert.throws(() => value(expr, input), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};
const parseFails = (s, message) => fails('units.parse(input.s)', 'eval_builtin_error', `units.parse: ${message}`, { s });
const bytesFails = (s, message) => fails(
  'units.parse_bytes(input.s)', 'eval_builtin_error', `units.parse_bytes: ${message}`, { s },
);

test('units.parse: decimal and binary suffixes, case, and milli against mega', () => {
  assert.equal(parse('12345'), 12345);
  assert.equal(parse('10K'), 10000);
  assert.equal(parse('10k'), 10000);
  assert.equal(parse('10KI'), 10240);
  assert.equal(parse('10Ki'), 10240);
  assert.equal(parse('100m'), 0.1);
  assert.equal(parse('100M'), 100000000);
  assert.equal(parse('100Mi'), 104857600);
  assert.equal(parse('100mi'), 104857600);
  assert.equal(parse('100G'), 100000000000);
  assert.equal(parse('100Gi'), 107374182400);
  assert.equal(parse('100T'), 100000000000000);
  assert.equal(parse('100Ti'), 109951162777600);
  assert.equal(parse('100P'), 100000000000000000);
  assert.equal(parse('100Pi'), 112589990684262400);
  assert.equal(parse('10E'), 10000000000000000000);
  assert.equal(parse('10Ei'), 11529215046068469760);
  assert.equal(parse('"100TI"'), 109951162777600);
  assert.equal(parse('""100K""'), 100000);
});

test('units.parse: exact fractions, with no trailing zeros and no point on an integer', () => {
  assert.equal(parse('500m'), 0.5);
  assert.equal(parse('0.0005K'), 0.5);
  assert.equal(parse('0.0000005M'), 0.5);
  assert.equal(parse('1.1K'), 1100);
  assert.equal(parse('1.1Ki'), 1126.4);
  assert.equal(parse('.5K'), 500);
  assert.equal(parse('1.500K'), 1500);
  assert.equal(parse('1.10'), 1.1);
  assert.equal(parse('0.00001'), 0.00001);
  assert.equal(parse('-3.5E2m'), -0.35);
  assert.equal(parse('-0K'), 0);
  assert.equal(parse('0.0'), 0);
  assert.ok(holds('units.parse("1G") == 1000000000'));
  assert.ok(holds('units.parse("1.005K") == 1005'));
  assert.ok(holds('units.parse("123456789012345678901234567890") == 123456789012345678901234567890'));
});

test('units.parse_bytes: byte suffixes, mega for m, and rounding to the nearest integer', () => {
  assert.equal(bytes('1KB'), 1000);
  assert.equal(bytes('10KIB'), 10240);
  assert.equal(bytes('10Kib'), 10240);
  assert.equal(bytes('100k'), 100000);
  assert.equal(bytes('100ki'), 102400);
  assert.equal(bytes('100m'), 100000000);
  assert.equal(bytes('100mb'), 100000000);
  assert.equal(bytes('100mib'), 104857600);
  assert.equal(bytes('300GiB'), 322122547200);
  assert.equal(bytes('"100TIB"'), 109951162777600);
  assert.equal(bytes('1.1KB'), 1100);
  assert.equal(bytes('1.1KiB'), 1126);
  assert.equal(bytes('.5KB'), 500);
  assert.equal(bytes('0.5'), 1);
  assert.equal(bytes('1.5'), 2);
  assert.equal(bytes('2.5'), 3);
  assert.equal(bytes('-0.5'), -1);
  assert.equal(bytes('-2.5'), -3);
  assert.equal(bytes('-0.4'), 0);
  assert.equal(bytes('0.00048828125KiB'), 1);
  assert.ok(holds('units.parse_bytes("128Gi") == units.parse_bytes("137438953472")'));
});

test('scientific notation, and an e that is the exa suffix instead', () => {
  assert.equal(parse('1e10'), 10000000000);
  assert.equal(parse('3.2E4'), 32000);
  assert.equal(parse('2.5e3K'), 2500000);
  assert.equal(parse('1e3M'), 1000000000);
  assert.equal(parse('1e3m'), 1);
  assert.equal(parse('5e1Gi'), 53687091200);
  assert.equal(parse('1e-2'), 0.01);
  assert.equal(parse('7.8E-1'), 0.78);
  assert.equal(parse('5E'), 5000000000000000000);
  assert.equal(parse('5e'), 5000000000000000000);
  assert.equal(bytes('1e3KB'), 1000000);
  assert.equal(bytes('3.2E2MiB'), 335544320);
  assert.equal(bytes('1e-2KB'), 10);
  assert.equal(bytes('5e6'), 5000000);
  assert.ok(holds('units.parse("5E") != 5'));
  assert.ok(holds('units.parse_bytes("5E") != 5'));
});

test('signs, bare fractions and leading zeros in the amount', () => {
  assert.equal(parse('+5K'), 5000);
  assert.equal(parse('-.5K'), -500);
  assert.equal(parse('5.K'), 5000);
  assert.equal(parse('007K'), 7000);
  assert.equal(parse('00.50K'), 500);
  assert.equal(bytes('-1.5KB'), -1500);
});

test('no amount, a malformed amount, an unknown suffix and spaces', () => {
  for (const s of ['', 'G', 'foo', '-', '-K', 'Inf']) parseFails(s, 'no amount provided');
  for (const s of ['', 'GB', 'foo']) bytesFails(s, 'no byte amount provided');
  for (const s of ['0.0.0', '.5.2', '.', '100x', '100KB', '100b', '100n', '1_000K', '5e+K', '5ee3']) {
    parseFails(s, 'could not parse amount to a number');
  }
  for (const s of ['0.0.0', '.5.2', '100x', '100b', '100constructor']) {
    bytesFails(s, 'could not parse byte amount to a number');
  }
  parseFails('100 k', 'spaces not allowed in resource strings');
  parseFails(' 327Mi ', 'spaces not allowed in resource strings');
  bytesFails('100 kb', 'spaces not allowed in resource strings');
  bytesFails(' 327MiB ', 'spaces not allowed in resource strings');
});

test('an exponent past the bound, however written; a long low-exponent mantissa is not', () => {
  parseFails('1e999999', 'exponent too large');
  parseFails('1e-999999', 'exponent too large');
  parseFails('10e10000000Ei', 'exponent too large');
  parseFails('1e999999K', 'exponent too large');
  bytesFails('1e999999KB', 'exponent too large');
  bytesFails('1e-999999KB', 'exponent too large');
  parseFails(`1${'0'.repeat(40000)}`, 'exponent too large');
  bytesFails(`1${'0'.repeat(40000)}`, 'exponent too large');
  assert.ok(holds('units.parse(input.s) > 0', { s: '1e30000' }));
  assert.ok(holds('units.parse(input.s) >= 0', { s: '1e-30000' }));
  assert.ok(holds('units.parse(input.s) > 0', { s: '1e30000K' }));
  assert.ok(holds('units.parse_bytes(input.s) > 0', { s: '1e30000KB' }));
  assert.equal(parse(`1.${'0'.repeat(40000)}`), 1);
  assert.equal(bytes(`1.${'0'.repeat(40000)}`), 1);
  assert.equal(parse('0e999999K'), 0);
});

test('a non-string operand is a type error; a builtin error is undefined when not strict', () => {
  fails('units.parse(input.s)', 'eval_type_error', 'units.parse: operand 1 must be string but got number', { s: 5 });
  fails('units.parse_bytes(input.s)', 'eval_type_error',
    'units.parse_bytes: operand 1 must be string but got boolean', { s: true });
  const modules = ['package test\nfoo := units.parse_bytes("1KB")\nbar := units.parse_bytes("foo")'];
  const rows = JSON.parse(rego({ modules, query: 'data.test = x' }));
  assert.deepEqual(rows.map((row) => row.bindings.x), [{ foo: 1000 }]);
});
