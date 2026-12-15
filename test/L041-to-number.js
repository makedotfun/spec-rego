// L041-to-number: to_number, format_int (DESIGN.md "Leaves").

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ query: `x := ${expr}` }))[0]?.bindings?.x;

test('to_number casts null, booleans, numbers and numeric strings', () => {
  assert.equal(value('to_number(null)'), 0);
  assert.equal(value('to_number(false)'), 0);
  assert.equal(value('to_number(true)'), 1);
  assert.equal(value('to_number(100.1)'), 100.1);
  assert.equal(value('to_number("-42.0")'), -42);
  assert.equal(value('to_number("3.14")'), 3.14);
  assert.equal(value('to_number("1e3")'), 1000);
  assert.equal(value('to_number(".5")'), 0.5);
  assert.equal(value('to_number("+2.")'), 2);
  assert.equal(value('to_number("0x1p4")'), 16);
  assert.equal(value('to_number("0")'), 0);
});

test('to_number refuses bad, non-finite and out-of-range strings', () => {
  const strict = (query) => () => rego({ query, strict: true });
  assert.throws(strict('x := to_number("broken")'), (e) => e.code === 'eval_builtin_error'
    && e.message.includes('invalid syntax'));
  for (const s of ['nan', 'inf', '-inf', 'Infinity', '-Infinity', '-nan', '-NaN', 'iNf']) {
    assert.throws(strict(`x := to_number("${s}")`), (e) => e.code === 'eval_type_error', s);
  }
  assert.throws(strict('x := to_number("1e1000")'), (e) => e.code === 'eval_builtin_error'
    && e.message.includes('value out of range'));
  assert.deepEqual(JSON.parse(rego({ query: 'x := to_number("broken")' })), []);
});

test('format_int truncates towards zero and writes the base', () => {
  assert.equal(value('format_int(15.5, 16)'), 'f');
  assert.equal(value('format_int(-15.5, 16)'), '-f');
  assert.equal(value('format_int(255, 16)'), 'ff');
  assert.equal(value('format_int(8, 8)'), '10');
  assert.equal(value('format_int(5, 2)'), '101');
  assert.equal(value('format_int(0.9, 10)'), '0');
  assert.equal(value('format_int(-0.9, 10)'), '0');
  assert.equal(value('format_int(18446744073709551617, 16)'), '10000000000000001');
  assert.equal(value('format_int(18446744073709551617, 10)'), '18446744073709551617');
  assert.equal(value('format_int(-18446744073709551617, 2)'),
    '-10000000000000000000000000000000000000000000000000000000000000001');
});

test('format_int refuses other bases', () => {
  assert.throws(() => rego({ query: 'x := format_int(4.1, 199)', strict: true }),
    (e) => e.code === 'eval_type_error' && e.message.includes('operand 2 must be one of {2, 8, 10, 16}'));
});
