// L061-sprintf: sprintf(format, values) as OPA v1.23.0 answers it. Expected outcomes are
// OPA's, probed on the pinned binary; the conversion of each argument (int64, *big.Int,
// float64, or the Rego text as a string) is OPA's, the formatting is Go's fmt.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query) => JSON.parse(rego({ query }))[0].expressions[0].value;
const fmt = (format, args) => run(`sprintf(${JSON.stringify(format)}, ${args})`);

test('the argument conversion OPA hands Go', () => {
  assert.equal(fmt('%T|%T|%T|%T|%T|%T', '[42, 4.5, "hi", true, null, [1]]'),
    'int64|float64|string|string|string|string');
  assert.equal(fmt('%T', '[123456789012345678901234567890]'), '*big.Int');
  assert.equal(fmt('%v|%s|%q', '[[1, "a"], {"a": 1}, set()]'), '[1, "a"]|{"a": 1}|"set()"');
  assert.equal(fmt('%d|%f|%t', '[4.5, 42, true]'), '%!d(float64=4.5)|%!f(int64=42)|%!t(string=true)');
});

test('integers: bases, precision, prefixes, zero padding', () => {
  assert.equal(fmt('%5.3d|%-5.3d|%05d|%.0d|', '[7, 7, -7, 0]'), '  007|007  |-0007||');
  assert.equal(fmt('%#b|%#o|%O|%#O|%#x|%#X', '[5, 8, 8, 8, 255, 255]'), '0b101|010|0o10|0o010|0xff|0XFF');
  assert.equal(fmt('%#08x|%#8x|%-#8x|', '[255, 255, 255]'), '0x000000ff|    0xff|0xff    |');
  assert.equal(fmt('%x|%b|%q|%s', '[-255, -5, 123456789012345678901234567890, 123456789012345678901234567890]'),
    '-ff|-101|%!q(big.Int=123456789012345678901234567890)|123456789012345678901234567890');
  assert.equal(fmt('%c|%q|%U|%#U|%U', '[65, 233, 65, 233, -1]'), "A|'é'|U+0041|U+00E9 'é'|U+FFFFFFFFFFFFFFFF");
});

test('floats: exact rounding, the %g threshold, hex and binary forms', () => {
  assert.equal(fmt('%.20f|%.20e|%.20g', '[0.1, 0.1, 0.1]'),
    '0.10000000000000000555|1.00000000000000005551e-01|0.10000000000000000555');
  assert.equal(fmt('%g|%g|%g|%g', '[100000.0, 1000000.0, 0.0001, 0.00001]'), '100000|1e+06|0.0001|1e-05');
  assert.equal(fmt('%v|%v|%v', '[100.0, 1234567.0, 0.30000000000000004]'), '100|1.234567e+06|0.30000000000000004');
  assert.equal(fmt('%#.3g|%#g|%.0f|%.0f|%.0f', '[1.0, 100000.0, 0.5, 1.5, 2.5]'), '1.00|100000.|0|2|2');
  assert.equal(fmt('%x|%.3x|%#x|%b', '[255.5, 255.5, 1.5, 1.0]'),
    '0x1.ffp+07|0x1.ff0p+07|0x1.8000p+00|4503599627370496p-52');
  assert.equal(fmt('%08.3f|%+08.3f|% 08.3f', '[3.14159, 3.14159, 3.14159]'), '0003.142|+003.142| 003.142');
});

test('strings: truncation by rune, quoting, hex of bytes', () => {
  assert.equal(fmt('%.2s|%5.2s|%-5s', '["héllo", "héllo", "hi"]'), 'hé|   hé|hi   ');
  assert.equal(fmt('%q|%+q|%#q|%#q', '["a\\tb€", "€", "abc", "a`b"]'), '"a\\tb€"|"\\u20ac"|`abc`|"a`b"');
  assert.equal(fmt('%x|% x|%.2x|%#x', '["ab", "ab", "héllo", "ab"]'), '6162|61 62|68c3|0x6162');
  assert.equal(fmt('%#v|%+v|% v', '["hi", 42, 42]'), '"hi"|42| 42');
});

test('indexes, stars, and the bad forms', () => {
  assert.equal(fmt('%[2]s %[1]s %s', '["a", "b"]'), 'b a b');
  assert.equal(fmt('%*d|%-*d|%.*f', '[5, 42, 5, 42, 2, 3.14159]'), '   42|42   |3.14');
  assert.equal(fmt('%[2]*[1]d', '[42, 5]'), '   42');
  assert.equal(fmt('%d %d', '[1]'), '1 %!d(MISSING)');
  assert.equal(fmt('%d', '[1, 2, "x"]'), '1%!(EXTRA int64=2, string=x)');
  assert.equal(fmt('%z|%[5]d|%[0]d', '[42]'), '%!z(int64=42)|%!d(BADINDEX)|%!d(BADINDEX)');
  assert.equal(fmt('100%%|%', '[]'), '100%|%!(NOVERB)');
  assert.equal(fmt('%*d|%.*f', '["x", 42, "x", 3.14]'), '%!(BADWIDTH)42|%!(BADPREC)3.140000');
  assert.equal(fmt('%5z|%.2z|%08z', '[42, 42, 42]'), '%!z(int64=   42)|%!z(int64=42)|%!z(int64=00000042)');
});

test('operand type errors are the standard ones', () => {
  const input = '{"f": 1, "a": "x"}';
  assert.throws(() => rego({ query: 'sprintf(input.f, [])', input, strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'sprintf: operand 1 must be string but got number');
  assert.throws(() => rego({ query: 'sprintf("%d", input.a)', input, strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'sprintf: operand 2 must be array but got string');
  assert.deepEqual(JSON.parse(rego({ query: 'sprintf(input.f, [])', input })), []);
});
