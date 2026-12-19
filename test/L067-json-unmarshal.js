import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { unmarshal } from '../src/builtins/json-unmarshal.js';
import { num } from '../src/core/number.js';

const parse = (text) => unmarshal('json.unmarshal', text);
const valid = (value) => builtinOf('json.is_valid').fn([value]);
const invalid = (text, issue) => assert.throws(() => parse(text), {
  code: 'eval_builtin_error', message: 'json.unmarshal: ' + issue,
});

test('keep precision, duplicate keys, surrogate decoding and null', () => {
  const x = parse('{"n":1,"n":1.00E+33,"k":[null,"\\ud83d\\udc4b","\\udc00"]}');
  assert.equal(x.get('n').text, '1.00E+33');
  assert.deepEqual(x.get('k'), [null, '👋', '\ufffd']);
  assert.equal(parse('  null\r\n'), null);
});

test('the predicate checks grammar even when conversion to Rego would fail', () => {
  for (const x of [num(3), true, null, '', '4 5', '[1,]', '12e+', '0 null']) assert.equal(valid(x), false);
  for (const x of ['null', 'false', '"\\uD800"', '1e40000', '{}']) assert.equal(valid(x), true);
  assert.throws(() => parse(true), { code: 'eval_type_error' });
});

test('numerical range is a property of the resulting JSON values', () => {
  for (const x of ['1e30102', '1e-30103', '5.01e-30104', '0e2147483648']) assert.equal(parse(x).text, x);
  for (const x of ['1e30103', '1e-30104', '1e40000', '1e-40000']) {
    invalid('{"a":[' + x + ']}', 'invalid number: number too big');
  }
  invalid('1e2147483648', 'invalid number: invalid float');
  assert.equal(parse('{"x":1e40000,"x":42}').get('x').text, '42');
});

test('differentiate end of stream from incomplete tokens', () => {
  for (const text of ['', '  \t\r\n']) invalid(text, 'EOF');
  for (const text of ['[', '{', 'tru', '5e-', '-', '"abc\\', '"\\u012', '{"k": ', '[{}']) {
    invalid(text, 'unexpected EOF');
  }
});

test('report the first illegal character in its grammatical context', () => {
  const cases = [
    ['{x:1}', "'x' looking for beginning of object key string"],
    ['{"a" 3}', "'3' after object key"],
    ['{"a":2 "b":1}', "'\"' after object key:value pair"],
    ['[true false]', "'f' after array element"],
    ['[0,]', "']' looking for beginning of value"],
    ['[1e+ ]', "' ' in numeric literal"],
    ['[falsx]', "'x' in literal false (expecting 'e')"],
    ['"\t"', "'\\t' in string"],
    ['🐱', "'🐱' looking for beginning of value"],
  ];
  for (const [value, issue] of cases) invalid(value, 'invalid character ' + issue);
});

test('malformed escape and a partial but possible escape have distinct diagnostics', () => {
  invalid('"\\u01xz"', 'invalid escape sequence \x60\\u01xz\x60 in string');
  invalid('"\\z"', 'invalid escape sequence \x60\\z\x60 in string');
  invalid('"\\u0f', 'unexpected EOF');
  invalid('"\\uéf050"', 'invalid escape sequence \x60\\uéf0\x60 in string');
  invalid('"\\😎"', 'invalid escape sequence "' + '\\\\' + '\\xf0" in string');
  invalid('"\\uabcé"', 'invalid escape sequence "\\\\uabc\\xc3" in string');
});

test('check the next token after a complete value', () => {
  invalid('[1] {"k":1}', "error: invalid character '{' after top-level value");
  invalid('true false', "error: invalid character '%!s(bool=false)' after top-level value");
  invalid('1 "xyz"', "error: invalid character 'xyz' after top-level value");
  assert.equal(parse('1 null').text, '1');
});

test('the evaluator decides whether errors abort the query', () => {
  const query = 'v = json.unmarshal(input)';
  const input = JSON.stringify('[0,]');
  assert.equal(rego({ query, input }), '[]');
  assert.throws(() => rego({ query, input, strict: true }), { code: 'eval_builtin_error' });
});

test('deep data, malformed or complete, uses no recursive descent', () => {
  const n = 4400;
  assert.equal(parse('['.repeat(n) + '33' + ']'.repeat(n)).length, 1);
  invalid('['.repeat(n) + '0', 'unexpected EOF');
});
