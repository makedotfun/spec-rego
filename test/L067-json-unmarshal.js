// L067-json-unmarshal: json.unmarshal and json.is_valid, Go's messages for a bad text (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (fn, text, strict = true) =>
  rego({ query: `x := ${fn}(input)`, input: JSON.stringify(text), strict });
const bound = (fn, text) => JSON.parse(run(fn, text)).map((row) => row.bindings?.x);
const raw = (text) => run('json.unmarshal', text);
const fails = (text, message) => assert.throws(() => run('json.unmarshal', text),
  (err) => err.name === 'RegoError' && err.code === 'eval_builtin_error' && err.message === message);

test('values: numbers keep their text, a repeated key keeps its last value', () => {
  assert.deepEqual(bound('json.unmarshal', '{"a":[1,2.50,-0,1e400],"a":2}'), [{ a: 2 }]);
  assert.match(raw('[2.50,-0,1E+2,123456789012345678901234567890]'), /\[2\.50,-0,1E\+2,123456789012345678901234567890\]/);
  assert.deepEqual(bound('json.unmarshal', '[null,true,false,"x",[],{}]'), [[null, true, false, 'x', [], {}]]);
  assert.deepEqual(bound('json.unmarshal', ' "\\u0061\\ud83d\\ude00" '), ['a😀']);
});

test('a lone surrogate escape reads as U+FFFD, in a value and in a key', () => {
  assert.deepEqual(bound('json.unmarshal', '"\\ud800"'), ['�']);
  assert.deepEqual(bound('json.unmarshal', '"a\\udc00b"'), ['a�b']);
  assert.deepEqual(bound('json.unmarshal', '{"\\ud800":1}'), [{ '�': 1 }]);
});

test('Go scanner messages for a bad text', () => {
  fails('', 'json.unmarshal: EOF');
  fails('  ', 'json.unmarshal: EOF');
  fails('{', 'json.unmarshal: unexpected EOF');
  fails('[1,]', "json.unmarshal: invalid character ']' looking for beginning of value");
  fails('{a:1}', "json.unmarshal: invalid character 'a' looking for beginning of object key string");
  fails('{"a" 1}', "json.unmarshal: invalid character '1' after object key");
  fails('{"a":1a}', "json.unmarshal: invalid character 'a' after object key:value pair");
  fails('[1 2]', "json.unmarshal: invalid character '2' after array element");
  fails('trux', "json.unmarshal: invalid character 'x' in literal true (expecting 'e')");
  fails('[-]', "json.unmarshal: invalid character ']' in numeric literal");
  fails('"a\tb"', "json.unmarshal: invalid character '\\t' in string");
  fails('"\\x"', 'json.unmarshal: invalid escape sequence `\\x` in string');
  fails('"\\u12"', 'json.unmarshal: invalid escape sequence `\\u12"` in string');
  fails('\uFEFF{}', "json.unmarshal: invalid character '\\ufeff' looking for beginning of value");
  fails('['.repeat(10001), 'json.unmarshal: exceeded max depth');
});

test('trailing data: one Token check, and a trailing null is never refused', () => {
  fails('01', "json.unmarshal: error: invalid character '1' after top-level value");
  fails('{"a":1} {}', "json.unmarshal: error: invalid character '{' after top-level value");
  fails('true false', "json.unmarshal: error: invalid character '%!s(bool=false)' after top-level value");
  fails('1 extra', "json.unmarshal: invalid character 'e' looking for beginning of value");
  assert.deepEqual(bound('json.unmarshal', '1 null 2'), [1]);
  assert.deepEqual(bound('json.unmarshal', '{} nullx'), [{}]);
});

test('the number range check: exponent forms only, after the whole text reads', () => {
  assert.match(raw('1e400'), /"x":1e400/);
  fails('1e40000', 'json.unmarshal: invalid number: number too big');
  fails('[1e-40000]', 'json.unmarshal: invalid number: number too big');
  fails('1e2147483648', 'json.unmarshal: invalid number: invalid float');
  assert.deepEqual(bound('json.unmarshal', '0e999999999'), [0]);
  assert.deepEqual(bound('json.unmarshal', '{"a":1e40000,"a":1}'), [{ a: 1 }]);
  fails('1e40000 2', "json.unmarshal: error: invalid character '2' after top-level value");
  assert.equal(run('json.unmarshal', '1e40000', false), '[]');
});

test('operands: unmarshal refuses a non-string, is_valid answers false', () => {
  assert.throws(() => rego({ query: 'x := json.unmarshal(input)', input: '1', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'json.unmarshal: operand 1 must be string but got number');
  for (const input of ['1', 'true', 'null', '[1]', '{"a":1}']) {
    const out = rego({ query: 'x := json.is_valid(input)', input, strict: true });
    assert.deepEqual(JSON.parse(out).map((row) => row.bindings?.x), [false]);
  }
});

test('json.is_valid is Go json.Valid over the whole text, range unchecked', () => {
  for (const [text, want] of [['', false], ['  ', false], ['{}', true], ['{', false],
    ['1 2', false], ['1 null', false], ['01', false], ['1e40000', true], ['"\\ud800"', true],
    ['\uFEFF{}', false], ['[1,]', false], ['['.repeat(10000) + ']'.repeat(10000), true],
    ['['.repeat(10001) + ']'.repeat(10001), false]]) {
    assert.deepEqual(bound('json.is_valid', text), [want], JSON.stringify(text.slice(0, 20)));
  }
});
