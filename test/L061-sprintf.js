// L061-sprintf: sprintf, Go's fmt verbs, flags, width and precision over Rego values (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: %v and %s print a value's Rego text (a string itself), numbers keep
// every digit, and Go's reports stand for a missing, extra, ill-typed or badly indexed argument.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (format, args) => {
  const rows = JSON.parse(rego({ query: `x := sprintf(${JSON.stringify(format)}, ${args})` }));
  return rows[0].bindings.x;
};
const rep = (value, n) => `[${Array(n).fill(value).join(', ')}]`;

test('%v, %+v and %#v print the Rego text of a value', () => {
  assert.equal(run('%v|%+v|%#v', rep('"hi"', 3)), 'hi|hi|"hi"');
  assert.equal(run('%v %v %v %v %v', '[true, null, {"a": 1}, {1, 2}, set()]'), 'true null {"a": 1} {1, 2} set()');
  assert.equal(run('hi %v', '[["there", 5, 3.14]]'), 'hi ["there", 5, 3.14]');
  assert.equal(run('%v', '[2e308]'), '2e308');
  assert.equal(run('%v', '[1.50]'), '1.50');
  assert.equal(run('%10v|%-10v|', rep('[1, 2]', 2)), '    [1, 2]|[1, 2]    |');
  assert.equal(run('%.3v', '["hello"]'), 'hel');
  assert.equal(run('%.3v', '[3.14159]'), '3.14');
});

test('%s prints text for every type, truncating by runes', () => {
  assert.equal(run('hi %s', '["there"]'), 'hi there');
  assert.equal(run('hi %s', '[true]'), 'hi true');
  assert.equal(run('%s', '[123456789123456789123]'), '123456789123456789123');
  assert.equal(run('%s', '[null]'), 'null');
  assert.equal(run('%.3s', '["日本語日"]'), '日本語');
  assert.equal(run('%5.1s|', '["日本"]'), '    日|');
  assert.equal(run('%3s|', '["日"]'), '  日|');
  assert.equal(run('%05s|%-5s|', rep('"hi"', 2)), '000hi|hi   |');
});

test('integer verbs over integers of any size', () => {
  assert.equal(run('%d %b %#b %o %#o %O %x %#x %X', rep('255', 9)),
    '255 11111111 0b11111111 377 0377 0o377 ff 0xff FF');
  assert.equal(run('%5d|%-5d|%05d|%+d|% d|%.3d|%8.3d|%-8.3d|', rep('42', 8)),
    '   42|42   |00042|+42| 42|042|     042|042     |');
  assert.equal(run('%x %#x % d', rep('-255', 3)), '-ff -0xff -255');
  assert.equal(run('%.0d|%#.0o|%#x|%#b|%#o|', rep('0', 5)), '|0|0x0|0b0|0|');
  assert.equal(run('%d', '[123456789123456789123456789]'), '123456789123456789123456789');
  assert.equal(run('%x', '[-123456789123456789]'), '-1b69b4bacd05f15');
  assert.equal(run('hi %02d', '[5]'), 'hi 05');
  assert.equal(run('hi %02X.%02X', '[127, 1]'), 'hi 7F.01');
  assert.equal(run('%d', '[1e3]'), '1000');
  assert.equal(run('%d', '[1.0]'), '1');
});

test('float verbs, rounding on the binary value', () => {
  assert.equal(run('%f, %3.1f, %.3f', '[0.0, 100.0, 0.0]'), '0.000000, 100.0, 0.000');
  assert.equal(run('%f', '[1e2]'), '100.000000');
  assert.equal(run('hi %.2f', '[3.1415]'), 'hi 3.14');
  assert.equal(run('%f %.2f %e %E %g %G', rep('3.14159265358979', 6)),
    '3.141593 3.14 3.141593e+00 3.141593E+00 3.14159265358979 3.14159265358979');
  assert.equal(run('%.0f %.0f %.0f', '[2.5, 3.5, -2.5]'), '2 4 -2');
  assert.equal(run('%f', '[-0.0]'), '-0.000000');
  assert.equal(run('%08.3f|%-8.3f|%+.2e|% .2e', rep('3.14159', 4)),
    '0003.142|3.142   |+3.14e+00| 3.14e+00');
  assert.equal(run('%e %g', rep('1e400', 2)), '1.000000e+400 1e+400');
  assert.equal(run('%e %g', rep('1e-400', 2)), '1.000000e-400 1e-400');
  assert.equal(run('%.25f', '[0.1]'), '0.1000000000000000000013553');
});

test('%g precision and exponent thresholds', () => {
  assert.equal(run('%g', '[100000.0]'), '100000');
  assert.equal(run('%g', '[1000000.0]'), '1e+06');
  assert.equal(run('%g', '[0.0001]'), '0.0001');
  assert.equal(run('%g', '[0.00001]'), '1e-05');
  assert.equal(run('%g', '[0.1]'), '0.1');
  assert.equal(run('%#g|%.3g|%.0g', rep('1.0', 3)), '1.00000|1|1');
  assert.equal(run('%.10g', '[123456789.123456789]'), '123456789.1');
  assert.equal(run('%g', '[0.0]'), '0');
  assert.equal(run('%#g', '[0.0]'), '0.00000');
});

test('hexadecimal float and string bytes', () => {
  assert.equal(run('%x', '[1.5]'), '0x1.8p+00');
  assert.equal(run('%.3x', '[3.14]'), '0x1.91fp+01');
  assert.equal(run('%x', '["日"]'), 'e697a5');
  assert.equal(run('%.1x', '["日"]'), 'e6');
  assert.equal(run('%.2x', '["é日"]'), 'c3a9');
  assert.equal(run('%.2X', '["éa"]'), 'C3A9');
  assert.equal(run('% x', '["hé"]'), '68 c3 a9');
});

test('%q quoting, %+q ASCII, %#q backquotes, %q of a rune', () => {
  assert.equal(run('%q', '["héllo"]'), '"héllo"');
  assert.equal(run('%+q', '["é日"]'), '"\\u00e9\\u65e5"');
  assert.equal(run('%#q', '["héllo"]'), '`héllo`');
  assert.equal(run('%#q', '["a`b"]'), '"a`b"');
  assert.equal(run('%q', '["a\\nb"]'), '"a\\nb"');
  assert.equal(run('%.2q', '["日本語"]'), '"日本"');
  assert.equal(run('%q %+q', rep('233', 2)), "'é' '\\u00e9'");
  assert.equal(run('%q', '[10]'), "'\\n'");
});

test('%t, %c and %U', () => {
  assert.equal(run('%t %t', '[true, false]'), 'true false');
  assert.equal(run('%5t|', '[true]'), ' true|');
  assert.equal(run('%c %U %#U', rep('65', 3)), "A U+0041 U+0041 'A'");
  assert.equal(run('%c', '[1114112]'), '\ufffd');
  assert.equal(run('%U', '[233]'), 'U+00E9');
  assert.equal(run('%5c|%-5c|', rep('65', 2)), '    A|A    |');
});

test('indexes, star width and precision, %%', () => {
  assert.equal(run('%[2]d %[1]d %d', '[10, 20]'), '20 10 20');
  assert.equal(run('%[3]*.[2]*[1]f', '[12.0, 2, 6]'), ' 12.00');
  assert.equal(run('%*d|', '[5, 42]'), '   42|');
  assert.equal(run('%-*d|', '[5, 42]'), '42   |');
  assert.equal(run('%*d|', '[-5, 42]'), '42   |');
  assert.equal(run('%.*f', '[2, 3.14159]'), '3.14');
  assert.equal(run('%.*f', '[-1, 3.14159]'), '3.141590');
  assert.equal(run('100%%', '[]'), '100%');
  assert.equal(run('%5%', '[]'), '    %');
  assert.equal(run('hi', '[]'), 'hi');
});

test("Go's reports: missing, extra, bad index, unknown and ill-typed verbs", () => {
  assert.equal(run('%d %d', '[1]'), '1 %!d(MISSING)');
  assert.equal(run('%d', '[1, 2, "x", true, null]'), '1%!(EXTRA int64=2, string=x, bool=true, <nil>)');
  assert.equal(run('%[5]d', '[10]'), '%!(BADINDEX)');
  assert.equal(run('%[0]d', '[10]'), '%!(BADINDEX)');
  assert.equal(run('%z', '[1]'), '%!z(int64=1)');
  assert.equal(run('%d', '["hi"]'), '%!d(string=hi)');
  assert.equal(run('%d', '[3.14]'), '%!d(*big.Float=3.14)');
  assert.equal(run('%t', '[1]'), '%!t(int64=1)');
  assert.equal(run('%q', '[true]'), '%!q(bool=true)');
  assert.equal(run('%p', '[null]'), '%!p(<nil>)');
  assert.equal(run('abc%', '[]'), 'abc%!(NOVERB)');
  assert.equal(run('%*d', '["x", 5]'), '%!(BADINDEX)%!d(string=x)%!(EXTRA int64=5)');
});

test('operand type errors, strict and not', () => {
  const query = 'x := sprintf(input.f, input.a)';
  for (const [input, message] of [
    ['{"f":1,"a":[]}', 'sprintf: operand 1 must be string but got number'],
    ['{"f":"%d","a":1}', 'sprintf: operand 2 must be array but got number'],
    ['{"f":"%d","a":"x"}', 'sprintf: operand 2 must be array but got string'],
  ]) {
    assert.throws(() => rego({ query, input, strict: true }),
      (err) => err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === message);
    assert.equal(rego({ query, input }), '[]');
  }
});
