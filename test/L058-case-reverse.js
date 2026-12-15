// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's: Go's strings.ToLower / strings.ToUpper (unicode.ToLower / unicode.ToUpper per rune,
// the simple case mapping) and its []rune reversal.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { builtinOf } from '../src/core/registry.js';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);
const value = (expr) => bound(`x := ${expr}`)[0];
const quoted = (text) => JSON.stringify(text);
const lower = (text) => value(`lower(${quoted(text)})`);
const upper = (text) => value(`upper(${quoted(text)})`);
const reverse = (text) => value(`strings.reverse(${quoted(text)})`);

test('lower and upper map ordinary text, and the empty string', () => {
  assert.equal(lower('AbCdEf'), 'abcdef');
  assert.equal(upper('AbCdEf'), 'ABCDEF');
  assert.equal(lower('HELLO World 123!'), 'hello world 123!');
  assert.equal(upper('hello World 123!'), 'HELLO WORLD 123!');
  assert.equal(lower(''), '');
  assert.equal(upper(''), '');
  assert.equal(lower('ÀÉÎÕŰ'), 'àéîõű');
  assert.equal(upper('àéîõű'), 'ÀÉÎÕŰ');
  assert.equal(lower('ΆΈΉΊΌΎΏ'), 'άέήίόύώ');
  assert.equal(upper('άέήίόύώ'), 'ΆΈΉΊΌΎΏ');
});

test('the mapping is per rune: no final sigma, no expansion', () => {
  // Go lowers Σ to σ wherever it sits; JavaScript's whole-string mapping would give a final ς.
  assert.equal(lower('ΟΣ'), 'οσ');
  assert.equal(lower('ΣΣ Σ'), 'σσ σ');
  assert.equal(lower('ςσ'), 'ςσ');
  assert.equal(upper('ςσ'), 'ΣΣ');
  // Runes whose full mapping expands have no simple mapping that way and stand in Go.
  assert.equal(upper('ß'), 'ß');
  assert.equal(lower('ẞ'), 'ß');
  assert.equal(upper('ßẞ'), 'ßẞ');
  assert.equal(lower('İ'), 'İ');
  assert.equal(upper('ﬀﬁﬂﬃﬄﬅﬆ'), 'ﬀﬁﬂﬃﬄﬅﬆ');
  assert.equal(upper('ŉǰΐΰև'), 'ŉǰΐΰև');
  assert.equal(upper('ᾀᾳ'), 'ᾀᾳ');
  assert.equal(lower('ᾈᾼ'), 'ᾀᾳ');
  assert.equal(upper('ᾈᾼ'), 'ᾈᾼ');
});

test("Go's case quirks: Kelvin sign, long s, Turkish i, digraphs, scripts", () => {
  assert.equal(lower('KÅΩ'), 'kåω');
  assert.equal(upper('KÅΩ'), 'KÅΩ');
  assert.equal(upper('ſµ'), 'SΜ');
  assert.equal(lower('ſµ'), 'ſµ');
  assert.equal(lower('İIıi'), 'İiıi');
  assert.equal(upper('İIıi'), 'İIII');
  assert.equal(lower('Ǆǅǆ'), 'ǆǆǆ');
  assert.equal(upper('Ǆǅǆ'), 'ǄǄǄ');
  assert.equal(lower('ǇǈǉǊǋǌǱǲǳ'), 'ǉǉǉǌǌǌǳǳǳ');
  assert.equal(upper('ǇǈǉǊǋǌǱǲǳ'), 'ǇǇǇǊǊǊǱǱǱ');
  assert.equal(lower('ᾈᾀᾼᾳι'), 'ᾀᾀᾳᾳι');
  assert.equal(upper('ᾈᾀᾼᾳι'), 'ᾈᾀᾼᾳΙ');
  assert.equal(lower('ᎠꭰᏰᏸ'), 'ꭰꭰᏸᏸ');
  assert.equal(upper('ᎠꭰᏰᏸ'), 'ᎠᎠᏰᏰ');
  assert.equal(lower('ႠᲐაⴀ'), 'ⴀააⴀ');
  assert.equal(upper('ႠᲐაⴀ'), 'ႠᲐᲐႠ');
  assert.equal(lower('𐐀𐐨'), '𐐨𐐨');
  assert.equal(upper('𐐀𐐨'), '𐐀𐐀');
  assert.equal(lower('ＡａⒶⓐⅠⅰ'), 'ａａⓐⓐⅰⅰ');
  assert.equal(upper('ＡａⒶⓐⅠⅰ'), 'ＡＡⒶⒶⅠⅠ');
  assert.equal(lower('Աաև'), 'աաև');
  assert.equal(upper('Աաև'), 'ԱԱև');
});

test('strings.reverse reverses runes, not grapheme clusters', () => {
  assert.equal(reverse('bar'), 'rab');
  assert.equal(reverse(''), '');
  assert.equal(reverse('a'), 'a');
  assert.equal(reverse('1😀𝛾'), '𝛾😀1');
  // The keycap's variation selector and enclosing mark are runes of their own and move separately.
  assert.equal(reverse('2️⃣'), '⃣️2');
  assert.equal(reverse('áb'), 'b́a');
  assert.equal(reverse('🇵🇰'), '🇰🇵');
  assert.equal(reverse('x👩‍💻y'), 'y💻‍👩x');
  assert.equal(reverse('�x'), 'x�');
  assert.equal(reverse(reverse('Abß😀')), 'Abß😀');
});

test('invalid UTF-8 (a lone surrogate) becomes U+FFFD, as Go range and strings.Map read it', () => {
  assert.equal(builtinOf('lower').fn(['\uD800A']), '\uFFFDa');
  assert.equal(builtinOf('upper').fn(['\uDC00a']), '\uFFFDA');
  assert.equal(builtinOf('strings.reverse').fn(['a\uD800b']), 'b\uFFFDa');
  assert.equal(builtinOf('strings.reverse').fn(['\uD800\uD800']), '\uFFFD\uFFFD');
  assert.equal(builtinOf('strings.reverse').fn(['\uDC00\uD800']), '\uFFFD\uFFFD');
  assert.equal(builtinOf('strings.reverse').fn(['a\uD83D\uDE00b']), 'b😀a');
  assert.equal(value('strings.reverse("\\ud800a")'), 'a�');
});

test('a non-string operand is eval_type_error in strict mode, undefined otherwise', () => {
  const strict = (query, data) => () => rego({ query, data, strict: true });
  assert.throws(
    strict('x := lower(data.foo)', '{"foo":1}'),
    (e) => e.code === 'eval_type_error' && e.message === 'lower: operand 1 must be string but got number',
  );
  assert.throws(
    strict('x := upper(data.foo)', '{"foo":true}'),
    (e) => e.code === 'eval_type_error' && e.message === 'upper: operand 1 must be string but got boolean',
  );
  assert.throws(
    strict('x := strings.reverse(data.foo)', '{"foo":123}'),
    (e) => e.code === 'eval_type_error' && e.message === 'strings.reverse: operand 1 must be string but got number',
  );
  assert.throws(
    strict('x := strings.reverse(data.foo)', '{"foo":{"bar":"baz"}}'),
    (e) => e.code === 'eval_type_error' && e.message === 'strings.reverse: operand 1 must be string but got object',
  );
  assert.throws(
    strict('x := lower(data.foo)', '{"foo":null}'),
    (e) => e.code === 'eval_type_error' && e.message === 'lower: operand 1 must be string but got null',
  );
  assert.deepEqual(JSON.parse(rego({ query: 'x := lower(data.foo)', data: '{"foo":1}' })), []);
  assert.deepEqual(JSON.parse(rego({ query: 'x := strings.reverse(data.foo)', data: '{"foo":[1]}' })), []);
});
