// L058-case-reverse: lower, upper, strings.reverse (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// which are Go's strings package: lower and upper map each code point on its own through Go's simple case map,
// so a final sigma is σ and a character whose full mapping expands (ß, İ, ﬀ) stands as it is, and
// strings.reverse reverses code points. A wrong operand is an eval_type_error that strict mode raises and
// non-strict mode leaves undefined; strings.reverse's error names it `reverse`.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('lower and upper map ASCII and beyond', () => {
  assert.deepEqual(bound('x := lower("AbCdEf")'), ['abcdef']);
  assert.deepEqual(bound('x := upper("AbCdEf")'), ['ABCDEF']);
  assert.deepEqual(bound('x := lower("")'), ['']);
  assert.deepEqual(bound('x := lower("KÅǅ")'), ['kåǆ']);
  assert.deepEqual(bound('x := upper("ǆµſ")'), ['ǄΜS']);
  assert.deepEqual(bound('lower("ABC", x)'), ['abc']);
});

test('the map is per code point, with no context and no expansion', () => {
  assert.deepEqual(bound('x := lower("ΟΣ")'), ['οσ']);
  assert.deepEqual(bound('x := lower("İ")'), ['İ']);
  assert.deepEqual(bound('x := upper("ß")'), ['ß']);
  assert.deepEqual(bound('x := upper("ﬀ")'), ['ﬀ']);
  assert.deepEqual(bound('x := upper("straße")'), ['STRAßE']);
});

test('strings.reverse reverses code points', () => {
  assert.deepEqual(bound('x := strings.reverse("bar")'), ['rab']);
  assert.deepEqual(bound('x := strings.reverse("")'), ['']);
  assert.deepEqual(bound('x := strings.reverse("1😀𝛾")'), ['𝛾😀1']);
  const input = JSON.stringify({ v: '2️⃣' });
  assert.deepEqual(bound('x := strings.reverse(input.v)', { input }), ['⃣️2']);
});

test('a bad operand errors strictly and is undefined otherwise', () => {
  const cases = [
    ['x := lower(input.n)', 'lower: operand 1 must be string but got number'],
    ['x := upper(input.o)', 'upper: operand 1 must be string but got object'],
    ['x := strings.reverse(input.n)', 'reverse: operand 1 must be string but got number'],
    ['x := strings.reverse(input.o)', 'reverse: operand 1 must be string but got object'],
  ];
  for (const [query, message] of cases) {
    const input = '{"n":123,"o":{"bar":"baz"}}';
    assert.deepEqual(bound(query, { input }), []);
    assert.throws(() => rego({ query, input, strict: true }), {
      name: 'RegoError',
      code: 'eval_type_error',
      message,
    });
  }
});
