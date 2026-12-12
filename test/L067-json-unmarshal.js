// L067-json-unmarshal: json.unmarshal and json.is_valid (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's: Go's encoding/json messages for a bad text, its magnitude bound for a number.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input) => rego({ query, input: JSON.stringify(input), strict: true });
const bindings = (query, input) => JSON.parse(run(query, input)).map((row) => row.bindings ?? {});

function builtinError(text, message) {
  assert.throws(() => run('x := json.unmarshal(input)', text), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('unmarshal reads a value exactly', () => {
  assert.deepEqual(bindings('x := json.unmarshal(input)', '[{"foo":[1,2,3]}]'), [{ x: [{ foo: [1, 2, 3] }] }]);
  assert.deepEqual(bindings('x := json.unmarshal(input)', ' {"a": 1, "a": 2} '), [{ x: { a: 2 } }]);
  assert.deepEqual(bindings('x := json.unmarshal(input)', '"\\ud800"'), [{ x: '�' }]);
  assert.deepEqual(bindings('x := json.unmarshal(input)', '{"\\ud800": 1}'), [{ x: { '�': 1 } }]);
  assert.deepEqual(bindings('x := json.unmarshal(input).a > 1', '{"a": 1e400}'), [{ x: true }]);
});

test('unmarshal refuses a non-string operand', () => {
  assert.throws(() => run('x := json.unmarshal(input)', 1), (err) => {
    assert.deepEqual([err.code, err.message],
      ['eval_type_error', 'json.unmarshal: operand 1 must be string but got number']);
    return true;
  });
});

test("a bad text earns Go's message", () => {
  builtinError('', 'json.unmarshal: EOF');
  builtinError('  ', 'json.unmarshal: EOF');
  builtinError('{', 'json.unmarshal: unexpected EOF');
  builtinError('x', "json.unmarshal: invalid character 'x' looking for beginning of value");
  builtinError('[1,]', "json.unmarshal: invalid character ']' looking for beginning of value");
  builtinError('{"a" 1}', "json.unmarshal: invalid character '1' after object key");
  builtinError('{"a":1 "b":2}', 'json.unmarshal: invalid character \'\\"\' after object key:value pair');
  builtinError('[1 2]', "json.unmarshal: invalid character '2' after array element");
  assert.deepEqual(bindings('x := json.unmarshal(input)', '{} {}'), [{ x: {} }]);
  assert.deepEqual(bindings('x := json.unmarshal(input)', '1 2'), [{ x: 1 }]);
  builtinError('{]', "json.unmarshal: invalid character ']' looking for beginning of object key string");
  builtinError('-x', "json.unmarshal: invalid character 'x' in numeric literal");
  builtinError('1.x', "json.unmarshal: invalid character 'x' after decimal point in numeric literal");
  builtinError('1ex', "json.unmarshal: invalid character 'x' in exponent of numeric literal");
  builtinError('trux', "json.unmarshal: invalid character 'x' in literal true (expecting 'e')");
  builtinError('"a\\x"', "json.unmarshal: invalid character 'x' in string escape code");
  builtinError('"a\\u12g4"', "json.unmarshal: invalid character 'g' in \\u hexadecimal character escape");
  builtinError('"a\tb"', "json.unmarshal: invalid character '\\t' in string literal");
  builtinError('['.repeat(10001), "json.unmarshal: invalid character '[' exceeded max depth");
});

test("a number past OPA's magnitude bound is refused", () => {
  builtinError('{"a": 1e40000}', 'json.unmarshal: number too big');
  builtinError('{"a": 1e2147483648}', 'json.unmarshal: number too big');
  builtinError('1e-40000', 'json.unmarshal: number too big');
  assert.deepEqual(bindings('x := json.unmarshal(input) > 1', '1e30102'), [{ x: true }]);
});

test('is_valid judges the text, and a non-string is false', () => {
  assert.deepEqual(bindings('x := json.is_valid(input)', ''), [{ x: false }]);
  assert.deepEqual(bindings('x := json.is_valid(input)', '  '), [{ x: false }]);
  assert.deepEqual(bindings('x := json.is_valid(input)', '{"json": "ok"}'), [{ x: true }]);
  assert.deepEqual(bindings('x := json.is_valid(input)', 'plainstring'), [{ x: false }]);
  assert.deepEqual(bindings('x := json.is_valid(input)', '1e40000'), [{ x: true }]);
  assert.deepEqual(bindings('x := json.is_valid(input)', 1), [{ x: false }]);
});
