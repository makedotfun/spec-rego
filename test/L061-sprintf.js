// L061-sprintf: sprintf (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's: values are
// pre-processed (float64 for a point/exponent number, int64 or big.Int for other numbers, Rego text as a
// string for the rest) and then Go's fmt verbs, flags, width and precision apply.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const sp = (format, values) => bound(`x := sprintf(${JSON.stringify(format)}, ${values})`);

test('plain verbs and pre-processing of values', () => {
  assert.deepEqual(sp('hi', '[]'), ['hi']);
  assert.deepEqual(sp('hi %s', '["there"]'), ['hi there']);
  assert.deepEqual(sp('hi %02d', '[5]'), ['hi 05']);
  assert.deepEqual(sp('hi %02X.%02X', '[127, 1]'), ['hi 7F.01']);
  assert.deepEqual(sp('hi %.2f', '[3.1415]'), ['hi 3.14']);
  assert.deepEqual(sp('hi %v', '[2e308]'), ['hi 2e308']);
  assert.deepEqual(sp('hi %s', '[true]'), ['hi true']);
  assert.deepEqual(sp('hi %v', '[["there", 5, 3.14]]'), ['hi ["there", 5, 3.14]']);
  assert.deepEqual(sp('%v %v %v %v', '[null, {1, 2}, {"a": 1}, set()]'), ['null {1, 2} {"a": 1} set()']);
  assert.deepEqual(sp('%T %T %T %T %T', '["a", true, 5, 5.5, 123456789123456789123]'),
    ['string string int64 float64 *big.Int']);
  assert.deepEqual(sp('%s', '[123456789123456789123]'), ['123456789123456789123']);
  assert.deepEqual(sp('%s %d %v', '[5, 5.5, 1.0]'), ['%!s(int64=5) %!d(float64=5.5) 1']);
  assert.deepEqual(sp('%w %j', '[1, 2]'), ['%!w(int64=1) %!j(int64=2)']);
  assert.deepEqual(sp('%v %v', '[18446744073709551617 + 1, 1e30 + 1]'),
    ['18446744073709551618 1000000000000000000000000000001']);
});

test('float verbs, Go rounding and exponent rules', () => {
  assert.deepEqual(sp('%f, %3.1f, %.3f', '[0.0, 100.0, 0.0]'), ['0.000000, 100.0, 0.000']);
  assert.deepEqual(sp('%f', '[1e2]'), ['100.000000']);
  assert.deepEqual(sp('%.0f %.0f %.2f', '[2.5, 3.5, 1.005]'), ['2 4 1.00']);
  assert.deepEqual(sp('%g %g %g %g', '[100000.0, 1000000.0, 0.0001, 0.00001]'),
    ['100000 1e+06 0.0001 1e-05']);
  assert.deepEqual(sp('%e %E %.2e', '[123.456, 123.456, 0.0]'), ['1.234560e+02 1.234560E+02 0.00e+00']);
  assert.deepEqual(sp('%#g %#.3g %x %b', '[1.5, 1.5, 1.5, 3.0]'), ['1.50000 1.50 0x1.8p+00 3p+00']);
  assert.deepEqual(sp('%+f|% f|%08.2f|%-8.2f|', '[1.5, 1.5, -1.5, 1.5]'),
    ['+1.500000| 1.500000|-0001.50|1.50    |']);
});

test('integer verbs, flags and precision', () => {
  assert.deepEqual(sp('%#x %#o %O %#b %x', '[255, 8, 8, 5, -255]'), ['0xff 010 0o10 0b101 -ff']);
  assert.deepEqual(sp('%.5d %.0d %+d % d %05d', '[42, 0, 42, 42, -42]'), ['00042  +42  42 -0042']);
  assert.deepEqual(sp('%c %q %U %#U', '[97, 97, 97, 97]'), ["a 'a' U+0061 U+0061 'a'"]);
  assert.deepEqual(sp('%c %q', '[1114112, 10]'), ['� \'\\n\'']);
});

test('string verbs count code points, %x precision counts bytes', () => {
  assert.deepEqual(sp('%x', '["日"]'), ['e697a5']);
  assert.deepEqual(sp('%.1x', '["日"]'), ['e6']);
  assert.deepEqual(sp('%.2x', '["é日"]'), ['c3a9']);
  assert.deepEqual(sp('%.2X', '["éa"]'), ['C3A9']);
  assert.deepEqual(sp('%.3s', '["日本語日"]'), ['日本語']);
  assert.deepEqual(sp('%5.1s|', '["日本"]'), ['    日|']);
  assert.deepEqual(sp('%3s|', '["日"]'), ['  日|']);
  assert.deepEqual(sp('%q %+q %#q % x', '["a\\nb", "é", "abc", "ab"]'),
    ['"a\\nb" "\\u00e9" `abc` 61 62']);
});

test('indexes, star width/precision, missing and extra arguments', () => {
  assert.deepEqual(sp('%[2]s %[1]s %s', '["a", "b", "c"]'), ['b a b']);
  // Go fmt's documented combined form: [n] before each '*' picks the width
  // and precision arguments, [n] immediately before the verb picks the
  // value; after a bracketed index the next verb uses n+1.
  assert.deepEqual(sp('%[3]*.[2]*[1]f', '[12.0, 2, 6]'), [' 12.00']);
  assert.deepEqual(sp('%d %d %#[1]x %#x', '[16, 17]'), ['16 17 0x10 0x11']);
  assert.deepEqual(sp('%-8[1]s|%s', '["ab", "cd"]'), ['ab      |cd']);
  // A width index alone also advances the sequence: the verb then takes
  // the argument after the width argument, here the third, and runs out.
  assert.deepEqual(sp('%[2]*d %d', '[42, 5, 7]'), ['    7 %!d(MISSING)']);
  assert.deepEqual(sp('%*d|%-*d|%.*f', '[5, 42, 5, 42, 2, 1.2345]'), ['   42|42   |1.23']);
  assert.deepEqual(sp('%d %d', '[1]'), ['1 %!d(MISSING)']);
  assert.deepEqual(sp('hi', '[1, "a"]'), ['hi%!(EXTRA int64=1, string=a)']);
  assert.deepEqual(sp('%[3]d', '[1, 2]'), ['%!(BADINDEX)']);
  assert.deepEqual(sp('%t %z %', '[true, "a"]'), ['%!t(string=true) %!z(string=a) %!(NOVERB)']);
  assert.deepEqual(sp('100%%', '[]'), ['100%']);
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := sprintf(input.n, [])', 'sprintf: operand 1 must be string but got number'],
    ['x := sprintf("%v", input.n)', 'sprintf: operand 2 must be array but got number'],
  ];
  for (const [query, message] of cases) {
    const input = '{"n":5}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
