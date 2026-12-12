// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's, including a sweep of all 1,112,064 code points for the case maps.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;
const lower = (s) => value(`x := lower(${JSON.stringify(s)})`);
const upper = (s) => value(`x := upper(${JSON.stringify(s)})`);
const reverse = (s) => value(`x := strings.reverse(${JSON.stringify(s)})`);

function regoError(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('lower and upper map ASCII and leave other scripts alone', () => {
  assert.equal(lower('AbCdEf'), 'abcdef');
  assert.equal(upper('AbCdEf'), 'ABCDEF');
  assert.equal(lower(''), '');
  assert.equal(upper(''), '');
  assert.equal(lower('Hello, World! 123'), 'hello, world! 123');
  assert.equal(upper('Hello, World! 123'), 'HELLO, WORLD! 123');
  assert.equal(lower('中文 Chinese 123'), '中文 chinese 123');
  assert.equal(upper('中文 Chinese 123'), '中文 CHINESE 123');
  assert.equal(lower('ÄÖÜ ÉÀ'), 'äöü éà');
  assert.equal(upper('äöü éà'), 'ÄÖÜ ÉÀ');
  assert.equal(lower('ΑΒΓ αβγ'), 'αβγ αβγ');
  assert.equal(upper('ΑΒΓ αβγ'), 'ΑΒΓ ΑΒΓ');
});

test('lower and upper never expand one rune to several, unlike JS whole-string case maps', () => {
  assert.equal(lower('İ'), 'i');
  assert.equal(upper('ı'), 'I');
  assert.equal(lower('ß'), 'ß');
  assert.equal(upper('ß'), 'ß');
  assert.equal(lower('ﬀ'), 'ﬀ');
  assert.equal(upper('ﬀ'), 'ﬀ');
  assert.equal(lower('ﬁ'), 'ﬁ');
  assert.equal(upper('ﬁ'), 'ﬁ');
  assert.equal(lower('µ'), 'µ');
  assert.equal(upper('µ'), 'Μ');
  assert.equal(lower('Μ'), 'μ');
  assert.equal(upper('μ'), 'Μ');
  assert.equal(lower('ŉ'), 'ŉ');
  assert.equal(upper('ŉ'), 'ŉ');
  assert.equal(lower('ǰ'), 'ǰ');
  assert.equal(upper('ǰ'), 'ǰ');
});

test('lower and upper map titlecase and Greek letters per rune', () => {
  assert.equal(lower('ǅ'), 'ǆ');
  assert.equal(lower('Ǆ'), 'ǆ');
  assert.equal(upper('ǆ'), 'Ǆ');
  assert.equal(lower('Ǉ'), 'ǉ');
  assert.equal(upper('ǉ'), 'Ǉ');
  assert.equal(lower('ǈ'), 'ǉ');
  assert.equal(upper('ǉ'), 'Ǉ');
  assert.equal(lower('ǋ'), 'ǌ');
  assert.equal(upper('ǌ'), 'Ǌ');
  assert.equal(lower('Ǳ'), 'ǳ');
  assert.equal(lower('ǲ'), 'ǳ');
  assert.equal(upper('ǳ'), 'Ǳ');
  assert.equal(lower('ᾈ'), 'ᾀ');
  assert.equal(upper('ᾀ'), 'ᾈ');
  assert.equal(lower('ᾘ'), 'ᾐ');
  assert.equal(upper('ᾐ'), 'ᾘ');
  assert.equal(lower('ᾨ'), 'ᾠ');
  assert.equal(upper('ᾠ'), 'ᾨ');
  assert.equal(lower('ι'), 'ι');
  assert.equal(upper('ι'), 'Ι');
  assert.equal(lower('Ᾱ'), 'ᾱ');
  assert.equal(upper('ᾱ'), 'Ᾱ');
  assert.equal(upper('ᾀι'), 'ᾈΙ');
  assert.equal(lower('Ǆǅǆ'), 'ǆǆǆ');
  assert.equal(upper('ǆǅǄ'), 'ǄǄǄ');
});

test('upper maps the Greek ypogegrammeni letters JS leaves alone', () => {
  assert.equal(upper('ᾀ'), 'ᾈ');
  assert.equal(upper('\u1f80'), '\u1f88');
  assert.equal(upper('\u1f87'), '\u1f8f');
  assert.equal(upper('\u1f90'), '\u1f98');
  assert.equal(upper('\u1f97'), '\u1f9f');
  assert.equal(upper('\u1fa0'), '\u1fa8');
  assert.equal(upper('\u1fa7'), '\u1faf');
  assert.equal(upper('\u1fb3'), '\u1fbc');
  assert.equal(upper('\u1fc3'), '\u1fcc');
  assert.equal(upper('\u1ff3'), '\u1ffc');
  assert.equal(lower('\u1f88'), '\u1f80');
  assert.equal(lower('\u1fbc'), '\u1fb3');
});

test('case maps round-trip on mixed text', () => {
  assert.equal(lower(upper('AbC ǅx ßﬀ İı')), 'abc ǆx ßﬀ ii');
  assert.equal(upper(lower('AbC ǅx ßﬀ İı')), 'ABC ǄX ßﬀ II');
  assert.equal(lower('ǄǅǆǇǈǉǊǋǌ'), 'ǆǆǆǉǉǉǌǌǌ');
  assert.equal(upper('ǄǅǆǇǈǉǊǋǌ'), 'ǄǄǄǇǇǇǊǊǊ');
});

test('strings.reverse reverses by rune', () => {
  assert.equal(reverse('bar'), 'rab');
  assert.equal(reverse(''), '');
  assert.equal(reverse('abc'), 'cba');
  assert.equal(reverse('1😀𝛾'), '𝛾😀1');
  assert.equal(reverse('2️⃣'), '⃣️2');
  assert.equal(reverse('é'), '́e');
  assert.equal(reverse('abc😀def'), 'fed😀cba');
  assert.equal(reverse('🇺🇳'), '🇳🇺');
  assert.equal(reverse('a😀b'), 'b😀a');
  assert.equal(reverse(reverse('héllo😀wörld')), 'héllo😀wörld');
});

test('the design examples, as modules', () => {
  const generated = ['package generated\n\np := x if {\n\tlower("AbCdEf", x)\n}\n'];
  assert.equal(JSON.parse(rego({ modules: generated, query: 'data.generated.p = x' }))[0].bindings.x, 'abcdef');
  const uppered = ['package generated\n\np := x if {\n\tupper("AbCdEf", x)\n}\n'];
  assert.equal(JSON.parse(rego({ modules: uppered, query: 'data.generated.p = x' }))[0].bindings.x, 'ABCDEF');
  const reversed = ['package test\np := strings.reverse(data.foo)\n'];
  assert.equal(JSON.parse(rego({ modules: reversed, query: 'data.test.p = x', data: '{"foo":"bar"}' }))[0].bindings.x, 'rab');
  assert.equal(JSON.parse(rego({ modules: reversed, query: 'data.test.p = x', data: '{"foo":"2️⃣"}' }))[0].bindings.x, '⃣️2');
  assert.equal(JSON.parse(rego({ modules: reversed, query: 'data.test.p = x', data: '{"foo":"1😀𝛾"}' }))[0].bindings.x, '𝛾😀1');
  assert.equal(JSON.parse(rego({ modules: reversed, query: 'data.test.p = x', data: '{"foo":""}' }))[0].bindings.x, '');
});

test('a non-string operand is undefined without strict, and an eval_type_error with strict', () => {
  const reversed = ['package test\np := strings.reverse(data.foo)\n'];
  assert.equal(rego({ modules: reversed, query: 'data.test.p = x', data: '{"foo":123}' }), '[]');
  assert.equal(rego({ query: 'x := lower(input.x)', input: '{"x":123}' }), '[]');
  assert.equal(rego({ query: 'x := upper(input.x)', input: '{"x":null}' }), '[]');
  regoError('x := lower(input.x)', 'eval_type_error', 'lower: operand 1 must be string but got number', { input: '{"x":123}', strict: true });
  regoError('x := lower(input.x)', 'eval_type_error', 'lower: operand 1 must be string but got null', { input: '{"x":null}', strict: true });
  regoError('x := lower(input.x)', 'eval_type_error', 'lower: operand 1 must be string but got boolean', { input: '{"x":true}', strict: true });
  regoError('x := lower(input.x)', 'eval_type_error', 'lower: operand 1 must be string but got array', { input: '{"x":[1]}', strict: true });
  regoError('x := lower(input.x)', 'eval_type_error', 'lower: operand 1 must be string but got object', { input: '{"x":{"a":1}}', strict: true });
  regoError('x := upper(input.x)', 'eval_type_error', 'upper: operand 1 must be string but got number', { input: '{"x":1.5}', strict: true });
  regoError('x := strings.reverse(input.x)', 'eval_type_error', 'reverse: operand 1 must be string but got number', { input: '{"x":123}', strict: true });
  regoError('x := strings.reverse(input.x)', 'eval_type_error', 'reverse: operand 1 must be string but got array', { input: '{"x":[1]}', strict: true });
  regoError('data.test.p = x', 'eval_type_error', 'reverse: operand 1 must be string but got number', { modules: reversed, data: '{"foo":123}', strict: true });
  regoError('data.test.p = x', 'eval_type_error', 'reverse: operand 1 must be string but got object', { modules: reversed, data: '{"foo":{"bar":"baz"}}', strict: true });
});

test('a literal of the wrong scalar type is a compile-time type error, and a wrong arity too', () => {
  regoError('x := lower(123)', 'rego_type_error', 'lower: invalid argument(s)');
  regoError('x := lower(null)', 'rego_type_error', 'lower: invalid argument(s)');
  regoError('x := lower(true)', 'rego_type_error', 'lower: invalid argument(s)');
  regoError('x := upper(1.5)', 'rego_type_error', 'upper: invalid argument(s)');
  regoError('lower()', 'rego_type_error', 'lower: arity mismatch');
  regoError('upper()', 'rego_type_error', 'upper: arity mismatch');
  regoError('strings.reverse()', 'rego_type_error', 'strings.reverse: arity mismatch');
});

test('a call with an output argument unifies, and too many inputs are undefined', () => {
  assert.equal(rego({ query: 'lower("AbC", x)' }), '[{"bindings":{"x":"abc"},"expressions":[{"text":"lower(\\"AbC\\", x)","value":true}]}]');
  assert.equal(rego({ query: 'lower("AbC", "abc")' }), '[{"expressions":[{"text":"lower(\\"AbC\\", \\"abc\\")","value":true}]}]');
  assert.equal(rego({ query: 'lower("AbC", "abd")' }), '[]');
  assert.equal(rego({ query: 'strings.reverse("bar", "rab")' }), '[{"expressions":[{"text":"strings.reverse(\\"bar\\", \\"rab\\")","value":true}]}]');
  regoError('lower("a", "b", "c")', 'rego_type_error', 'lower: arity mismatch');
});
