// L080-units: units.parse, units.parse_bytes (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// units.parse is exact rational arithmetic rendered as an integer or with ten decimal places, units.parse_bytes
// is a 64-bit big.Float truncated toward zero.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The raw text of x in `x := <expr>`, so a number's spelling (1.0000000000, -0.0000000000) is checked too.
const text = (expr) => rego({ query: `x := ${expr}` }).match(/"x":([^}]*)/)[1];
const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0].bindings.x;

function builtinError(expr, message) {
  assert.throws(() => rego({ query: `x := ${expr}`, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('units.parse: decimal and binary units, m milli against M mega', () => {
  const cases = [
    ['"0"', '0'], ['"12345"', '12345'], ['"10K"', '10000'], ['"10k"', '10000'], ['"10Ki"', '10240'],
    ['"10KI"', '10240'], ['"10kI"', '10240'], ['"200M"', '200000000'], ['"100mi"', '104857600'],
    ['"100Mi"', '104857600'], ['"100mI"', '104857600'], ['"300Gi"', '322122547200'],
    ['"100g"', '100000000000'], ['"100T"', '100000000000000'], ['"100Ti"', '109951162777600'],
    ['"100P"', '100000000000000000'], ['"100Pi"', '112589990684262400'],
    ['"10E"', '10000000000000000000'], ['"10e"', '10000000000000000000'],
    ['"10Ei"', '11529215046068469760'], ['"1G"', '1000000000'],
  ];
  for (const [arg, want] of cases) assert.equal(text(`units.parse(${arg})`), want, arg);
});

test('units.parse: fractions print with ten decimal places, integers without', () => {
  assert.equal(text('units.parse("500m")'), '0.5000000000');
  assert.equal(text('units.parse("0.0005K")'), '0.5000000000');
  assert.equal(text('units.parse("1.1Ki")'), '1126.4000000000');
  assert.equal(text('units.parse(".5K")'), '500');
  assert.equal(text('units.parse("5.K")'), '5000');
  assert.equal(text('units.parse("0.12345678905")'), '0.1234567891');
  assert.equal(text('units.parse("-0.12345678905")'), '-0.1234567891');
  assert.equal(text('units.parse("5e-11")'), '0.0000000001');
  assert.equal(text('units.parse("1e-11")'), '0.0000000000');
  assert.equal(text('units.parse("-1e-20")'), '-0.0000000000');
  assert.equal(text('units.parse("-0")'), '0');
  // Milli's multiplier is the double nearest 0.001, so 1000m is a hair over 1, not the integer 1.
  assert.equal(text('units.parse("1000m")'), '1.0000000000');
  assert.equal(text('units.parse("-1000m")'), '-1.0000000000');
});

test('units.parse: scientific notation, signs and quotes', () => {
  assert.equal(value('units.parse("1e10")'), 10000000000);
  assert.equal(value('units.parse("3.2E4")'), 32000);
  assert.equal(value('units.parse("2.5e3K")'), 2500000);
  assert.equal(value('units.parse("1e-2")'), 0.01);
  assert.equal(value('units.parse("-3.5E2m")'), -0.35);
  assert.equal(value('units.parse("+5K")'), 5000);
  assert.equal(value('units.parse("-5K")'), -5000);
  assert.equal(value('units.parse("\\"100TI\\"")'), 109951162777600);
  // A trailing e/E with no exponent digits is the exa unit.
  assert.equal(text('units.parse("5E")'), '5000000000000000000');
  assert.equal(value('units.parse("1e3e")'), 1e21);
});

test('units.parse_bytes: byte units are case-insensitive, b optional but not alone', () => {
  const cases = [
    ['"0"', 0], ['"12345"', 12345], ['"10KB"', 10000], ['"10kb"', 10000], ['"10KIB"', 10240],
    ['"10Kib"', 10240], ['"100k"', 100000], ['"100ki"', 102400], ['"200mb"', 200000000],
    ['"100m"', 100000000], ['"100mi"', 104857600], ['"300GiB"', 322122547200],
    ['"100g"', 100000000000], ['"100tib"', 109951162777600], ['"100p"', 100000000000000000],
    ['"10eb"', 10000000000000000000], ['"\\"100TIB\\""', 109951162777600],
    ['"1e3KB"', 1000000], ['"3.2E2MiB"', 335544320], ['"1e-2KB"', 10], ['".5KB"', 500],
  ];
  for (const [arg, want] of cases) assert.equal(value(`units.parse_bytes(${arg})`), want, arg);
  builtinError('units.parse_bytes("100b")', 'units.parse_bytes: byte unit b not recognized');
  builtinError('units.parse("100KB")', 'units.parse: unit KB not recognized');
});

test('units.parse_bytes: 64-bit float arithmetic, truncated toward zero', () => {
  assert.equal(value('units.parse_bytes("1.1KiB")'), 1126);
  assert.equal(value('units.parse_bytes("-1.5KB")'), -1500);
  assert.equal(value('units.parse_bytes("-0.5")'), 0);
  // The amount is rounded to 64 bits before the multiply, as Go's big.Float does it.
  assert.equal(value('units.parse_bytes("0.001mb")'), 999);
  assert.equal(value('units.parse_bytes("-0.001mb")'), -999);
  assert.equal(value('units.parse_bytes("9999999999.99999999995")'), 10000000000);
});

test('errors: no amount, spaces, unparseable amount, unrecognized unit', () => {
  for (const [fn, word] of [['units.parse', ''], ['units.parse_bytes', 'byte ']]) {
    builtinError(`${fn}("")`, `${fn}: no ${word}amount provided`);
    builtinError(`${fn}("foo")`, `${fn}: no ${word}amount provided`);
    builtinError(`${fn}("0.0.0")`, `${fn}: could not parse ${word}amount to a number`);
    builtinError(`${fn}(".5.2")`, `${fn}: could not parse ${word}amount to a number`);
    builtinError(`${fn}("100 k")`, `${fn}: spaces not allowed in resource strings`);
    builtinError(`${fn}(" 327Mi ")`, `${fn}: spaces not allowed in resource strings`);
  }
  builtinError('units.parse("1XYZ")', 'units.parse: unit XYZ not recognized');
  builtinError('units.parse_bytes("1XYZ")', 'units.parse_bytes: byte unit xyz not recognized');
  builtinError('units.parse("-K")', 'units.parse: could not parse amount to a number');
  builtinError('units.parse(".K")', 'units.parse: could not parse amount to a number');
  builtinError('units.parse("1-2K")', 'units.parse: could not parse amount to a number');
  // Not strict, a builtin error only leaves the call undefined.
  assert.equal(rego({ query: 'x := units.parse("foo")' }), '[]');
  assert.equal(rego({ query: 'x := units.parse_bytes("foo")' }), '[]');
});

test('errors: exponent digits and result magnitude are bounded', () => {
  for (const fn of ['units.parse', 'units.parse_bytes']) {
    builtinError(`${fn}("1e1000000")`, `${fn}: exponent too large`);
    builtinError(`${fn}("1e999999")`, `${fn}: exponent too large`);
    builtinError(`${fn}("1e-999999")`, `${fn}: exponent too large`);
    builtinError(`${fn}("1e30103")`, `${fn}: exponent too large`);
    builtinError(`${fn}("1e-30103")`, `${fn}: exponent too large`);
    assert.equal(value(`${fn}("1e30000") > 0`), true);
    assert.equal(value(`${fn}("1e-30000") >= 0`), true);
    assert.equal(value(`${fn}("0e999999")`), 0);
  }
  const longInt = `1${'0'.repeat(40000)}`;
  const longFrac = `1.${'0'.repeat(40000)}`;
  builtinError(`units.parse("${longInt}")`, 'units.parse: exponent too large');
  builtinError(`units.parse_bytes("${longInt}")`, 'units.parse_bytes: exponent too large');
  assert.equal(value(`units.parse("${longFrac}") == 1`), true);
  assert.equal(value(`units.parse_bytes("${longFrac}") == 1`), true);
});

test('operand type', () => {
  for (const fn of ['units.parse', 'units.parse_bytes']) {
    assert.throws(() => rego({ query: `x := ${fn}(input)`, input: '5', strict: true }), (err) => {
      assert.deepEqual([err.code, err.message],
        ['eval_type_error', `${fn}: operand 1 must be string but got number`]);
      return true;
    });
  }
  assert.deepEqual(JSON.parse(rego({ query: 'units.parse("1K", x)' }))[0].bindings, { x: 1000 });
});
