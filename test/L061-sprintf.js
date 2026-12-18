// L061-sprintf: check Go's dispatch, formatting and cursor state through the public Rego API.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function show(format, values) {
  const query = 'sprintf(' + JSON.stringify(format) + ', [' + values + '], x)';
  return JSON.parse(rego({ query }))[0].bindings.x;
}

test('OPA chooses the Go type from spelling and range', () => {
  assert.equal(show('%T %T %T %T %T', '1,1.0,1e3,1e400,9223372036854775808'),
    'int64 float64 float64 string *big.Int');
  assert.equal(show('%t %v %s', 'false, {3,1}, null'), '%!t(string=false) {1, 3} null');
  assert.equal(show('%d', '-0'), '0');
  assert.equal(show('%d', '1.0'), '%!d(float64=1)');
});

test('integer padding and alternate forms', () => {
  assert.equal(show('%#08x %#O %.0d %+.4d', '42,9,0,6'), '0x0000002a 0o011  +0006');
  assert.equal(show('%#020x %+v', '9223372036854775808,9223372036854775808'),
    '0x008000000000000000 +9223372036854775808');
  assert.equal(show('%#U %U %+q', '65,-1,128512'), "U+0041 'A' U+FFFFFFFFFFFFFFFF '\\U0001f600'");
});

test('rune width, byte precision and literal quoting', () => {
  assert.equal(show('%4.2s|%# .2X|%#q|%+q', '"😀猫a","😀","a","é"'), '  😀猫|0XF0 0X9F|`a`|"\\u00e9"');
  assert.equal(show('%#v', '[true,"x"]'), '"[true, \\"x\\"]"');
});

test('float rounding, shortest decimal, binary mantissa and signed zero', () => {
  assert.equal(show('%.0f %.1f %#g %b', '2.5,1.25,1e6,5e-324'), '2 1.2 1.00000e+06 1p-1074');
  assert.equal(show('%.0x %X %v', '1.5,5e-324,-0.0'), '0x1p+01 0X1P-1074 -0');
  assert.equal(show('%.250f', '0.5'), '0.5' + '0'.repeat(249));
});

test('indexed fields, invalid stars and leftover operands', () => {
  assert.equal(show('%[1]*.[2]*[3]f %% %[1]d', '6,2,1.125'), '  1.12 % 6');
  assert.equal(show('%*.*s', 'true,-2'), '%!(BADWIDTH)%!(BADPREC)%!s(MISSING)');
  assert.equal(show('%[1].2d%[0]s', '42'), '%!d(BADINDEX)%!s(BADINDEX)');
  assert.equal(show('%', '1'), '%!(NOVERB)%!(EXTRA int64=1)');
});

test('rule body and strict operand checks', () => {
  const modules = ['package t\np := sprintf(input[0], input[1])'];
  const query = 'data.t.p = x';
  assert.equal(JSON.parse(rego({ modules, query, input: '["%v", [7]]' }))[0].bindings.x, '7');
  assert.throws(() => rego({ modules, query, input: '["", false]', strict: true }),
    { code: 'eval_type_error', message: 'sprintf: operand 2 must be array but got boolean' });
});

test('pointer formatting keeps repeated indexes identical and separates allocations', () => {
  const [first, again, second] = show('%[1]p %#[1]p %[2]p', '9223372036854775808,9223372036854775808').split(' ');
  assert.equal(first, '0x' + again);
  assert.notEqual(first, second);
  const query = 'sprintf("%p", [9223372036854775808]) == sprintf("%p", [9223372036854775808])';
  assert.equal(JSON.parse(rego({ query }))[0].expressions[0].value, false);
});

test('a number literal may start with its decimal point', () => {
  assert.equal(show('%f, %3.1f, %.3f', '0.0, 100.0, .0'), '0.000000, 100.0, 0.000');
  assert.equal(show('%v %v %v', '-.50, .05e1,.5'), '-0.5 0.5 0.5');
  for (const query of ['a.5', '[1].5', '.5.5', '.5x', '.e5', '.']) {
    assert.throws(() => rego({ query }), { code: 'rego_parse_error' });
  }
});
