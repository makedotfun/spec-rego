// L041-to-number: to_number, format_int (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, compared as
// whole result JSON.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"s":"a","arr":[1],"base":16.0,"bad":199}';
const run = (query) => rego({ query, input, strict: true });
const bound = (query) => JSON.parse(run(query)).map((row) => row.bindings?.x);
function error(query, code, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('to_number converts each scalar type', () => {
  assert.deepEqual(bound('x := [to_number("-42.0"), to_number(false), to_number(100.1), to_number(null), to_number(true)]'),
    [[-42, 0, 100.1, 0, 1]]);
  assert.equal(run('x := to_number("1.50")'),
    '[{"bindings":{"x":1.50},"expressions":[{"text":"x := to_number(\\"1.50\\")","value":true}]}]');
  assert.deepEqual(bound('x := to_number("0x1p4")'), [16]);
  assert.deepEqual(bound('x := to_number("+5")'), [5]);
  assert.deepEqual(bound('x := to_number(".5")'), [0.5]);
});

test('to_number refuses non-finite and unreadable strings', () => {
  error('x := to_number("broken")', 'eval_builtin_error',
    'to_number: strconv.ParseFloat: parsing "broken": invalid syntax');
  error('x := to_number("1e400")', 'eval_builtin_error',
    'to_number: strconv.ParseFloat: parsing "1e400": value out of range');
  for (const s of ['nan', '-NaN', 'inf', '-Infinity', 'iNf']) {
    error(`x := to_number("${s}")`, 'eval_type_error', 'to_number: operand 1 must be a finite number');
  }
  error('x := to_number(input.arr)', 'eval_type_error',
    'to_number: operand 1 must be one of {null, boolean, number, string} but got array');
});

test('format_int truncates toward zero and writes each base exactly', () => {
  assert.deepEqual(bound('x := format_int(15.5, 16)'), ['f']);
  assert.deepEqual(bound('x := format_int(-15.9, 16)'), ['-f']);
  assert.deepEqual(bound('x := format_int(-0.5, 10)'), ['0']);
  assert.deepEqual(bound('x := format_int(255, input.base)'), ['ff']);
  assert.deepEqual(bound('x := format_int(18446744073709551617, 16)'), ['10000000000000001']);
  assert.deepEqual(bound('x := format_int(-18446744073709551617, 2)'),
    ['-10000000000000000000000000000000000000000000000000000000000000001']);
  assert.equal(run('x := format_int(8, 8)'),
    '[{"bindings":{"x":"10"},"expressions":[{"text":"x := format_int(8, 8)","value":true}]}]');
});

test('format_int refuses a base outside the four', () => {
  error('x := format_int(4.1, input.bad)', 'eval_type_error',
    'format_int: operand 2 must be one of {2, 8, 10, 16}');
  error('x := format_int(input.s, 10)', 'eval_type_error',
    'format_int: operand 1 must be number but got string');
  error('x := format_int(4, input.s)', 'eval_type_error',
    'format_int: operand 2 must be number but got string');
});
