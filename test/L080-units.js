// L080-units: units.parse, units.parse_bytes. Expected outcomes are OPA v1.23.0's: the
// decimal suffixes m (milli), K, M, G, T, P, E and the binary Ki, Mi, Gi, Ti, Pi, Ei for
// units.parse (m and M case-sensitive, the rest not), the same with an optional b and m as
// mega for units.parse_bytes, truncated to an integer; exact multiplication, so 500m is
// exactly 0.5; and the exponent bound past 2^100000 / below 2^-100001.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L080-units.json'), 'utf8'));

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});
const value = (fn, s) => bindings(`x := ${fn}(${JSON.stringify(s)})`).map((row) => row.x);
const raw = (fn, s) => rego({ query: `x := ${fn}(${JSON.stringify(s)})` });
const fails = (fn, s, message) => {
  assert.deepEqual(bindings(`x := ${fn}(${JSON.stringify(s)})`), [], `${fn}(${s}) loose`);
  assert.throws(
    () => rego({ query: `x := ${fn}(${JSON.stringify(s)})`, strict: true }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'eval_builtin_error', `${fn}: ${message}`]);
      return true;
    },
    `${fn}(${s})`,
  );
};

test('all examples/L080-units.json cases pass (155 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 155);
  for (const c of EXAMPLES) {
    if (c.expect.error !== undefined) {
      assert.throws(() => rego(c), (err) => {
        assert.equal(err.code, c.expect.error.code, c.id);
        assert.ok(err.message.includes(c.expect.error.contains), c.id);
        return true;
      }, c.id);
    } else {
      const rows = JSON.parse(rego(c)).map((row) => row.bindings ?? {});
      assert.deepEqual(rows, c.expect.result, c.id);
    }
  }
});

test('units.parse suffix table, milli against mega, case', () => {
  const table = [
    ['100m', 0.1], ['100', 100], ['100k', 100000], ['100K', 100000],
    ['100M', 100000000], ['100g', 100000000000], ['100G', 100000000000],
    ['100t', 100000000000000], ['100T', 100000000000000],
    ['100p', 100000000000000000], ['100P', 100000000000000000],
    ['10e', 10000000000000000000], ['10E', 10000000000000000000],
    ['100ki', 102400], ['100KI', 102400], ['100Ki', 102400],
    ['100mi', 104857600], ['100MI', 104857600], ['100mI', 104857600],
    ['100gi', 107374182400], ['100ti', 109951162777600],
    ['100pi', 112589990684262400], ['10ei', 11529215046068469760],
    ['10EI', 11529215046068469760],
  ];
  for (const [s, want] of table) assert.deepEqual(value('units.parse', s), [want], s);
  assert.deepEqual(value('units.parse', '500m'), [0.5]);
  assert.deepEqual(value('units.parse', '0.0005K'), [0.5]);
  assert.deepEqual(value('units.parse', '0.0000005M'), [0.5]);
  assert.deepEqual(value('units.parse', '1.1Ki'), [1126.4]);
  assert.deepEqual(value('units.parse', '-3.5E2m'), [-0.35]);
});

test('units.parse_bytes suffix table, optional b, truncation', () => {
  const table = [
    ['100', 100], ['100b', 100], ['100B', 100], ['100k', 100000], ['100KB', 100000],
    ['100ki', 102400], ['100KiB', 102400], ['100m', 100000000], ['100mb', 100000000],
    ['100mi', 104857600], ['100MiB', 104857600], ['100g', 100000000000],
    ['100gb', 100000000000], ['100gi', 107374182400], ['100gib', 107374182400],
    ['100t', 100000000000000], ['100tb', 100000000000000],
    ['100ti', 109951162777600], ['100tib', 109951162777600],
    ['100p', 100000000000000000], ['100pb', 100000000000000000],
    ['100pi', 112589990684262400], ['100pib', 112589990684262400],
    ['10e', 10000000000000000000], ['10eb', 10000000000000000000],
    ['10ei', 11529215046068469760], ['10eib', 11529215046068469760],
  ];
  for (const [s, want] of table) assert.deepEqual(value('units.parse_bytes', s), [want], s);
  assert.deepEqual(value('units.parse_bytes', '1.1KB'), [1100]);
  assert.deepEqual(value('units.parse_bytes', '1.1KiB'), [1126]);
  assert.deepEqual(value('units.parse_bytes', '1.9'), [1]);
  assert.deepEqual(value('units.parse_bytes', '-1.9'), [-1]);
  assert.deepEqual(value('units.parse_bytes', '-1.1KiB'), [-1126]);
  assert.deepEqual(value('units.parse_bytes', '0.5'), [0]);
  assert.deepEqual(value('units.parse_bytes', '-0.5'), [0]);
  assert.deepEqual(value('units.parse_bytes', '2.9999999999999999KB'), [2999]);
});

test('amounts: signs, fractions, exponents, quotes, exact text', () => {
  assert.deepEqual(value('units.parse', '+5K'), [5000]);
  assert.deepEqual(value('units.parse', '-5K'), [-5000]);
  assert.deepEqual(value('units.parse', '.5K'), [500]);
  assert.deepEqual(value('units.parse', '5.K'), [5000]);
  assert.deepEqual(value('units.parse', '007K'), [7000]);
  assert.deepEqual(value('units.parse', '1_000K'), [1000000]);
  assert.deepEqual(value('units.parse', '1/2K'), [500]);
  assert.deepEqual(value('units.parse', '1/2m'), [0.0005]);
  assert.deepEqual(value('units.parse_bytes', '1/3KB'), [333]);
  assert.deepEqual(value('units.parse', '1e3K'), [1000000]);
  assert.deepEqual(value('units.parse', '1E+3K'), [1000000]);
  assert.deepEqual(value('units.parse', '1e-2K'), [10]);
  assert.deepEqual(value('units.parse', '1e3e'), [1e21]);
  assert.deepEqual(value('units.parse', '"100TI"'), [109951162777600]);
  assert.deepEqual(value('units.parse_bytes', '"100TIB"'), [109951162777600]);
  assert.ok(raw('units.parse', '1G').includes('"x":1000000000'));
  assert.ok(raw('units.parse', '1e-5').includes('"x":1e-05'));
  assert.ok(raw('units.parse', '0.0001').includes('"x":0.0001'));
  assert.ok(raw('units.parse', '123456.7').includes('"x":123456.7'));
  assert.ok(raw('units.parse', '1234567.8').includes('"x":1.2345678e+06'));
  assert.ok(raw('units.parse', '-0').includes('"x":-0'));
  assert.ok(raw('units.parse_bytes', '-0').includes('"x":0'));
  assert.ok(raw('units.parse', '123456789012345678901234567890')
    .includes('"x":123456789012345678901234567890'));
  assert.deepEqual(bindings('units.parse("1K", x)'), [{ x: 1000 }]);
  assert.deepEqual(bindings('units.parse_bytes("1KB", 1000)'), [{}]);
  assert.deepEqual(bindings('units.parse_bytes("1KB", 1001)'), []);
});

test('errors: no amount, bad amount, spaces, unknown unit, operand type', () => {
  for (const s of ['', 'G', 'foo', 'inf']) fails('units.parse', s, 'no amount provided');
  for (const s of ['', 'GB', 'foo']) fails('units.parse_bytes', s, 'no byte amount provided');
  for (const s of ['0.0.0', '.5.2', '--5K', '.K', '-K', '1/0K', '1__0K', "'100K'", '100\tK']) {
    fails('units.parse', s, 'could not parse amount to a number');
  }
  fails('units.parse_bytes', '0.0.0', 'could not parse byte amount to a number');
  for (const s of ['100 K', ' 100K', '100K ']) {
    fails('units.parse', s, 'spaces not allowed in resource strings');
    fails('units.parse_bytes', s, 'spaces not allowed in resource strings');
  }
  fails('units.parse', '100KB', 'unknown unit: "KB"');
  fails('units.parse', '100n', 'unknown unit: "n"');
  fails('units.parse', '100u', 'unknown unit: "u"');
  fails('units.parse', '100x', 'unknown unit: "x"');
  fails('units.parse_bytes', '100bb', 'unknown unit: "bb"');
  fails('units.parse_bytes', '100kbb', 'unknown unit: "kbb"');
  for (const [fn, input, type] of [
    ['units.parse', '1', 'number'], ['units.parse_bytes', 'true', 'boolean'],
    ['units.parse', 'null', 'null'], ['units.parse_bytes', '[]', 'array'],
    ['units.parse', '{}', 'object'],
  ]) {
    assert.deepEqual(bindings(`x := ${fn}(input)`, { input }), []);
    assert.throws(() => rego({ query: `x := ${fn}(input)`, input, strict: true }), (err) => {
      assert.deepEqual([err.code, err.message],
        ['eval_type_error', `${fn}: operand 1 must be string but got ${type}`]);
      return true;
    });
  }
});

test('exponent bound: in range, out of range, zero exempt', () => {
  assert.ok(raw('units.parse', '1e30000').includes(`"x":1${'0'.repeat(30000)}`));
  assert.ok(raw('units.parse', '1e-30000').includes('"x":1e-30000'));
  assert.deepEqual(value('units.parse', '0e999999'), [0]);
  assert.deepEqual(value('units.parse', `1.${'0'.repeat(40000)}`), [1]);
  for (const s of ['1e999999', '1e-999999', '1e30103', '1e-30104', '1e999999K',
    '10e10000000Ei', `1${'0'.repeat(40000)}`]) {
    fails('units.parse', s, 'exponent too large');
  }
  for (const s of ['1e999999', '1e-999999', '1e999999KB', '10e10000000EiB']) {
    fails('units.parse_bytes', s, 'exponent too large');
  }
});
