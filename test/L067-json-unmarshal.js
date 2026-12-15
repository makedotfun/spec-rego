// L067-json-unmarshal: json.unmarshal and json.is_valid (DESIGN.md "Leaves"). Every expected outcome here is
// OPA v1.23.0's own (`opa eval --format json`, with --strict-builtin-errors where strict).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const call = (fn, t, strict) => rego({ query: `x := ${fn}(input.t)`, input: JSON.stringify({ t }), strict });
const value = (t) => JSON.parse(call('json.unmarshal', t, true))[0]?.bindings.x;
// The bound value's text, numbers exactly as written.
const exact = (t) => /^\[\{"bindings":\{"x":(.*)\},"expressions"/.exec(call('json.unmarshal', t, true))[1];
const valid = (t) => JSON.parse(call('json.is_valid', t, false))[0].bindings.x;
const fails = (t, message, code = 'eval_builtin_error') => assert.throws(() => call('json.unmarshal', t, true),
  (err) => err.name === 'RegoError' && err.code === code && err.message === `json.unmarshal: ${message}`);

test('values, numbers kept as written, the last of a repeated key, lone surrogates as U+FFFD', () => {
  assert.deepEqual(value(' {"b": [1, true, null], "a": "x"} '), { a: 'x', b: [1, true, null] });
  assert.deepEqual(value('{"a":1,"a":2}'), { a: 2 });
  assert.equal(exact('[1.50, -0, 1e3, 12345678901234567890123]'), '[1.50,-0,1e3,12345678901234567890123]');
  assert.equal(value('"\\ud800"'), '�');
  assert.equal(value('"\\ud83d\\ude00"'), '\u{1f600}');
  assert.equal(exact('1e400'), '1e400');
  assert.equal(exact('1e-2147483648'), '1e-2147483648');
  assert.equal(value('1 null'), 1);
});

test('a bad text fails with Go\'s message', () => {
  fails('', 'EOF');
  fails('  ', 'EOF');
  fails('[1,', 'unexpected EOF');
  fails('tru', 'unexpected EOF');
  fails('x', "invalid character 'x' looking for beginning of value");
  fails('[1 2]', "invalid character '2' after array element");
  fails('{"a"}', "invalid character '}' after object key");
  fails('{"a":1 "b":2}', 'invalid character \'"\' after object key:value pair');
  fails('{"a":1,}', "invalid character '}' looking for beginning of object key string");
  fails("{'a':1}", "invalid character '\\'' looking for beginning of object key string");
  fails('--1', "invalid character '-' in numeric literal");
  fails('1.x', "invalid character 'x' in numeric literal");
  fails('nulx', "invalid character 'x' in literal null (expecting 'l')");
  fails('"a\tb"', "invalid character '\\t' in string");
  fails(' 1', "invalid character '\\u00a0' looking for beginning of value");
  fails('"\\x"', 'invalid escape sequence `\\x` in string');
  fails('"\\u12g4"', 'invalid escape sequence `\\u12g4` in string');
  fails('"\\é"', 'invalid escape sequence "\\\\\\xc3" in string');
  fails('['.repeat(10001) + ']'.repeat(10001), 'exceeded max depth');
});

test('a second value after the first', () => {
  fails('1 2', "error: invalid character '2' after top-level value");
  fails('01', "error: invalid character '1' after top-level value");
  fails('true false', "error: invalid character '%!s(bool=false)' after top-level value");
  fails('"a" "b"', "error: invalid character 'b' after top-level value");
  fails('1 [', "error: invalid character '[' after top-level value");
  fails('{} x', "invalid character 'x' looking for beginning of value");
  fails('[]]', "invalid character ']' looking for beginning of value");
});

test('numbers OPA cannot hold', () => {
  fails('1e2147483648', 'invalid number: invalid float');
  fails('[1e40000]', 'invalid number: number too big');
  fails('1e30103', 'invalid number: number too big');
  fails('1e-30104', 'invalid number: number too big');
  assert.equal(exact('1e30102'), '1e30102');
  assert.equal(exact('{"a":1e99999,"a":1}'), '{"a":1}');
  assert.deepEqual(JSON.parse(call('json.unmarshal', '1e40000', false)), []);
});

test('operands that are no string', () => {
  fails(1, 'operand 1 must be string but got number', 'eval_type_error');
  assert.deepEqual(JSON.parse(call('json.unmarshal', [1], false)), []);
  assert.equal(valid(1), false);
  assert.equal(valid(null), false);
});

test('json.is_valid is one value and blanks, whatever its numbers', () => {
  for (const t of ['null', ' [1, {"a": "\\ud800"}] ', '1e2147483648', '\r\n1\r\n']) assert.equal(valid(t), true, t);
  for (const t of ['', ' ', '{', '1 null', '1 2', '"\\x"', 'tru', ' 1']) assert.equal(valid(t), false, t);
});
