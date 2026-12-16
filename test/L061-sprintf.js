// L061-sprintf. Exercise the public query path, including strict errors.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, options) => JSON.parse(rego({ query, ...options }));
const output = (fmt, args) => rows('sprintf(' + JSON.stringify(fmt) + ', [' + args + '])')[0].expressions[0].value;

test('preserves numeric kinds and avoids rounding large integers', () => {
  assert.equal(output('%T %T %T %T', '1, 1.0, 1e0, 2e308'), 'int64 float64 float64 string');
  assert.equal(output('%d %d', '-0, -9223372036854775808'), '0 -9223372036854775808');
  assert.equal(output('%T %s', '9223372036854775808, 123456789123456789123'), '*big.Int 123456789123456789123');
  assert.equal(output('%#x', '18446744073709551616'), '0x10000000000000000');
});

test('integer signs, alternate bases and zero precision', () => {
  assert.equal(output('%#08x %+#o %#O', '-42, 65, 65'), '-0x000002a +0101 0o0101');
  assert.equal(output('[%5.0d] [%08.4d]', '0,42'), '[     ] [    0042]');
  assert.equal(output('%+v %+#v % 6d', '3,4,12'), '3 4     12');
});

test('rounds binary64 ties to even and preserves negative zero', () => {
  assert.equal(output('%.0f %.0f %.2f', '2.5,3.5,2.675'), '2 4 2.67');
  assert.equal(output('%+.1f %08.2f', '-0.0,-1.25'), '-0.0 -0001.25');
  assert.equal(output('%v %g %.4g %#g', '1e6,1e-5,9999.9,0.0012'), '1e+06 1e-05 1e+04 0.00120000');
  assert.equal(output('%E %.2e', '0.0,12.375'), '0.000000E+00 1.24e+01');
});

test('hexadecimal floats, binary exponents and subnormal numbers', () => {
  assert.equal(output('%x %#X %b', '1.25,1.0,1.0'), '0x1.4p+00 0X1.P+00 4503599627370496p-52');
  assert.equal(output('%.0x %b', '1.75,5e-324'), '0x1p+01 1p-1074');
});

test('string precision counts runes except for hex bytes', () => {
  assert.equal(output('%4.2s/%.2x/%# X', '"A😀B","日","é"'), '  A😀/e697/0XC3 0XA9');
  assert.equal(output('%+q|%#v', '"😀\\n","a"'), '"\\U0001f600\\n"|"a"');
  assert.equal(output('%#q', '"abc"'), '\x60abc\x60');
  assert.equal(output('%#U %c %q', '65,128512,39'), "U+0041 'A' 😀 '\\''");
});

test('non-number values use their Rego spelling as strings', () => {
  assert.equal(output('%T %t %v', 'null,true,{"a":{3,1,2}}'), 'string %!t(string=true) {"a": {1, 2, 3}}');
  assert.equal(output('%s %v', 'set(),[null,false]'), 'set() [null, false]');
});

test('indexed width and precision, reordered values and percent', () => {
  assert.equal(output('%[2]*.[1]*[3]f %%', '2,7,3.14159'), '   3.14 %');
  assert.equal(output('%[2]s %s %[1]s', '"a","b","c"'), 'b c a');
  assert.equal(output('%0*d!', '-4,1'), '1   !');
});

test('malformed fields and missing, extra or mismatched values', () => {
  assert.equal(output('%d %s', '1'), '1 %!s(MISSING)');
  assert.equal(output('%[0]v', '1'), '%!v(BADINDEX)');
  assert.equal(output('%*.*s', 'false,-1,"OK"'), '%!(BADWIDTH)%!(BADPREC)OK');
  assert.equal(output('%', '1,"x"'), '%!(NOVERB)%!(EXTRA int64=1, string=x)');
  assert.equal(output('%s %d', '3, "z"'), '%!s(int64=3) %!d(string=z)');
});

test('output arguments, comprehensions and missing subexpressions', () => {
  assert.deepEqual(rows('sprintf("%v", [[x | x := [2,3][_]]], out)')[0].bindings, { out: '[2, 3]' });
  assert.deepEqual(rows('sprintf("%v", [input.missing])'), []);
});

test('runtime operand failures respect strict mode', () => {
  const query = 'sprintf(input[0], input[1])';
  for (const [input, message] of [
    ['[1,[]]', 'operand 1 must be string but got number'],
    ['["",null]', 'operand 2 must be array but got null'],
  ]) {
    assert.deepEqual(rows(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError', code: 'eval_type_error', message: 'sprintf: ' + message,
    });
  }
  assert.throws(() => rego({ query: 'sprintf("x")' }), { code: 'rego_type_error', message: 'sprintf: arity mismatch' });
});
