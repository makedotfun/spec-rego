// L061-sprintf: sprintf (DESIGN.md "Leaves"). Every expected outcome here is OPA v1.23.0's own (`opa eval --format
// json`, with --strict-builtin-errors where strict).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input, strict = true) =>
  rego({ query, input: input === undefined ? undefined : JSON.stringify(input), strict });
// sprintf(format, args) where args is Rego text, so numbers keep their text (1.0 is no 1).
const fmt = (format, args) => JSON.parse(run(`x := sprintf(${JSON.stringify(format)}, [${args}])`))[0].bindings.x;
const fails = (query, input, code, message) => assert.throws(() => run(query, input),
  (err) => err.name === 'RegoError' && err.code === code && err.message === message);

test('integers: int64 under Go\'s integer verbs and flags', () => {
  assert.equal(fmt('%05d', '-5'), '-0005');
  assert.equal(fmt('%8.3d', '-5'), '    -005');
  assert.equal(fmt('%#x', '255'), '0xff');
  assert.equal(fmt('%#o', '0'), '0');
  assert.equal(fmt('%O', '255'), '0o377');
  assert.equal(fmt('%c', '128512'), '\u{1f600}');
  assert.equal(fmt('%q', '1114112'), "'�'");
  assert.equal(fmt('%+q', '128512'), "'\\U0001f600'");
  assert.equal(fmt('%#U', '128512'), "U+1F600 '\u{1f600}'");
  assert.equal(fmt('%d', '1.0'), '%!d(float64=1)');
});

test('integers past int64 are *big.Int, which formats itself', () => {
  assert.equal(fmt('%x', '-9223372036854775809'), '-8000000000000001');
  assert.equal(fmt('%#X', '123456789012345678901234567890'), '0X18EE90FF6C373E0EE4E3F0AD2');
  assert.equal(fmt('%040d', '9223372036854775808'), '0000000000000000000009223372036854775808');
  assert.equal(fmt('%+v', '9223372036854775808'), '+9223372036854775808');
  assert.equal(fmt('%e', '9223372036854775808'), '%!e(big.Int=9223372036854775808)');
  assert.equal(fmt('%T', '9223372036854775808'), '*big.Int');
});

test('floats: shortest digits, exact rounding half to even, hex and binary forms', () => {
  assert.equal(fmt('%v', '1e21'), '1e+21');
  assert.equal(fmt('%v', '123456.0'), '123456');
  assert.equal(fmt('%v', '1234567.0'), '1.234567e+06');
  assert.equal(fmt('%v', '2e308'), '2e308');
  assert.equal(fmt('%e', '5e-324'), '4.940656e-324');
  assert.equal(fmt('%f', '-0.0'), '-0.000000');
  assert.equal(fmt('%.0f', '2.5'), '2');
  assert.equal(fmt('%.17g', '0.1'), '0.10000000000000001');
  assert.equal(fmt('%.60f', '1e-50'), '0.000000000000000000000000000000000000000000000000010000000000');
  assert.equal(fmt('%+010.2f', '-2.5'), '-000002.50');
  assert.equal(fmt('%#g', '1.0'), '1.00000');
  assert.equal(fmt('%x', '3.14159'), '0x1.921f9f01b866ep+01');
  assert.equal(fmt('%.3x', '1e6'), '0x1.e84p+19');
  assert.equal(fmt('%b', '1.0'), '4503599627370496p-52');
});

test('strings: runes for %s and %q, bytes for %x; other values are their Rego text', () => {
  assert.equal(fmt('%q', '"a\\tb\\"\\\\"'), '"a\\tb\\"\\\\"');
  assert.equal(fmt('%q', '"\\u0007\\u007f"'), '"\\a\\x7f"');
  assert.equal(fmt('%+q', '"日本語"'), '"\\u65e5\\u672c\\u8a9e"');
  assert.equal(fmt('%#q', '"hi"'), '`hi`');
  assert.equal(fmt('%#q', '"`x`"'), '"`x`"');
  assert.equal(fmt('% x', '"日本語"'), 'e6 97 a5 e6 9c ac e8 aa 9e');
  assert.equal(fmt('%.2s', '"日本語"'), '日本');
  assert.equal(fmt('%05s', '"hi"'), '000hi');
  assert.equal(fmt('%d', '"hi"'), '%!d(string=hi)');
  assert.equal(fmt('%v', '{"b": 1, "a": [2]}'), '{"a": [2], "b": 1}');
  assert.equal(fmt('%v', 'set()'), 'set()');
  assert.equal(fmt('%q', '[1, "a"]'), '"[1, \\"a\\"]"');
  assert.equal(fmt('%d', 'null'), '%!d(string=null)');
});

test('directives gone wrong are written into the text', () => {
  assert.equal(fmt('%', '1'), '%!(NOVERB)%!(EXTRA int64=1)');
  assert.equal(fmt('%d %d', '1'), '1 %!d(MISSING)');
  assert.equal(fmt('%d', '1, "a", 2.5, true'), '1%!(EXTRA string=a, float64=2.5, string=true)');
  assert.equal(fmt('%[2]d %[1]d', '1, 2'), '2 1');
  assert.equal(fmt('%[3]d', '1, 2'), '%!d(BADINDEX)');
  assert.equal(fmt('%[1]2d', '1'), '%!d(BADINDEX)');
  assert.equal(fmt('%[x]d', '1'), '%!d(BADINDEX)');
  assert.equal(fmt('%*d|', '-5, 42'), '42   |');
  assert.equal(fmt('%*d', '"a", 1'), '%!(BADWIDTH)1');
  assert.equal(fmt('%.*d', '-1, 5'), '%!(BADPREC)5');
  assert.equal(fmt('%3%|', ''), '%|');
  assert.equal(fmt('%ñ', '1'), '%!ñ(int64=1)');
  assert.equal(fmt('%!d', '1'), '%!!(int64=1)d');
  assert.equal(fmt('%w', '1'), '%!w(int64=1)');
});

test('operands: a string, then an array', () => {
  const type = 'eval_type_error';
  fails('x := sprintf(input.f, [1])', { f: 1 }, type, 'sprintf: operand 1 must be string but got number');
  fails('x := sprintf("%d", input.a)', { a: 1 }, type, 'sprintf: operand 2 must be array but got number');
  fails('x := sprintf("%d", input.a)', { a: { b: 1 } }, type, 'sprintf: operand 2 must be array but got object');
  assert.deepEqual(JSON.parse(run('x := sprintf(input.f, [1])', { f: 1 }, false)), []);
  fails('x := sprintf(1, [])', undefined, 'rego_type_error', 'sprintf: invalid argument(s)');
});
