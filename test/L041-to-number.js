// L041-to-number: to_number, format_int (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: to_number
// casts null and false to 0 and true to 1, reads a string as Go's strconv.ParseFloat at float64 precision and
// writes it in fixed notation, and refuses the NaN and infinity spellings with eval_type_error; format_int
// truncates toward zero in bases 2, 8, 10 and 16, exact for an integer however many digits it has. A wrong
// operand is an eval_type_error (or, for an unreadable string, an eval_builtin_error) that strict mode raises
// and non-strict mode leaves undefined.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('to_number casts booleans, null and numbers', () => {
  assert.deepEqual(bound('x := to_number(true)'), [1]);
  assert.deepEqual(bound('x := to_number(false)'), [0]);
  assert.deepEqual(bound('x := to_number(null)'), [0]);
  assert.deepEqual(bound('x := to_number(100.1)'), [100.1]);
  assert.deepEqual(bound('to_number("-42.0", x)'), [-42]);
});

test('to_number reads a string as a Go float64 in fixed notation', () => {
  assert.deepEqual(bound('x := to_number("3.14159")'), [3.14159]);
  assert.deepEqual(bound('x := to_number(".5")'), [0.5]);
  assert.deepEqual(bound('x := to_number("+5.")'), [5]);
  assert.deepEqual(bound('x := to_number("1_000.5")'), [1000.5]);
  assert.deepEqual(bound('x := to_number("0x1.8p1")'), [3]);
  assert.ok(rego({ query: 'x := to_number("1e21")' }).includes('"x":1000000000000000000000'));
  assert.ok(rego({ query: 'x := to_number("1.23e-7")' }).includes('"x":0.000000123'));
  assert.ok(rego({ query: 'x := to_number("-0")' }).includes('"x":-0'));
  assert.ok(rego({ query: 'x := to_number("12345678901234567890")' }).includes('"x":12345678901234567000'));
  assert.deepEqual(bound('x := to_number("1e-999")'), [0]);
  // Just past halfway between the second and third subnormals: one rounding, to the third.
  const thirdSubnormal = `"x":0.${'0'.repeat(322)}15`;
  assert.ok(rego({ query: 'x := to_number("0x50000000000001p-1127")' }).includes(thirdSubnormal));
});

test('format_int truncates toward zero in each base', () => {
  assert.deepEqual(bound('x := format_int(15.5, 16)'), ['f']);
  assert.deepEqual(bound('x := format_int(-15.5, 16)'), ['-f']);
  assert.deepEqual(bound('x := format_int(255, 2)'), ['11111111']);
  assert.deepEqual(bound('x := format_int(255, 8)'), ['377']);
  assert.deepEqual(bound('x := format_int(255, 10)'), ['255']);
  assert.deepEqual(bound('x := format_int(0, 16)'), ['0']);
  assert.deepEqual(bound('x := format_int(-0.5, 10)'), ['0']);
  assert.deepEqual(bound('format_int(3.1, 10, x)'), ['3']);
});

test('format_int is exact past 64 bits for an integer operand', () => {
  const big = '18446744073709551617';
  assert.deepEqual(bound(`x := format_int(${big}, 16)`), ['10000000000000001']);
  assert.deepEqual(bound(`x := format_int(${big}, 10)`), [big]);
  assert.deepEqual(bound(`x := format_int(-${big}, 2)`), [`-1${'0'.repeat(63)}1`]);
  assert.deepEqual(bound('x := format_int(1e20, 10)'), ['100000000000000000000']);
});

test('a bad operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := to_number("broken")', 'eval_builtin_error',
      'to_number: strconv.ParseFloat: parsing "broken": invalid syntax'],
    ['x := to_number("nan")', 'eval_type_error', 'to_number: operand 1 must be number but got string'],
    ['x := to_number("+NaN")', 'eval_builtin_error',
      'to_number: strconv.ParseFloat: parsing "+NaN": invalid syntax'],
    ['x := to_number("-nan")', 'eval_builtin_error',
      'to_number: strconv.ParseFloat: parsing "-nan": invalid syntax'],
    ['x := to_number("-Infinity")', 'eval_type_error', 'to_number: operand 1 must be number but got string'],
    ['x := to_number("1e999")', 'eval_builtin_error',
      'to_number: strconv.ParseFloat: parsing "1e999": value out of range'],
    ['x := to_number(input.v)', 'eval_type_error',
      'to_number: operand 1 must be one of {null, boolean, number, string} but got array'],
    ['x := format_int(4.1, 199)', 'eval_type_error', 'format_int: operand 2 must be one of {2, 8, 10, 16}'],
    ['x := format_int(input.v, 10)', 'eval_type_error', 'format_int: operand 1 must be number but got array'],
    ['x := format_int(4, input.f)', 'eval_type_error',
      'format_int: operand 2 must be integer number but got floating-point number'],
  ];
  for (const [query, code, message] of cases) {
    const input = '{"v":[1],"f":1.5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code, message });
  }
});
