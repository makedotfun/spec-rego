// L067-json-unmarshal: json.unmarshal, json.is_valid (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: Go encoding/json decoding and its messages for a bad text.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings.x);
const unmarshal = (text) => run('x := json.unmarshal(input)', { input: JSON.stringify(text) });

test('values decode as Go decodes them', () => {
  assert.deepEqual(unmarshal('[{"foo":[1,2,3]}]'), [[{ foo: [1, 2, 3] }]]);
  assert.deepEqual(unmarshal('{"a":1,"a":2}'), [{ a: 2 }]);
  assert.deepEqual(unmarshal('  true '), [true]);
  assert.deepEqual(unmarshal('"\\ud800"'), ['�']);
  assert.deepEqual(unmarshal('{"\\ud800":1}'), [{ '�': 1 }]);
  assert.deepEqual(run('x := json.unmarshal("{\\"a\\": 1e400}").a > 1'), [true]);
});

test('is_valid', () => {
  assert.deepEqual(run('x := json.is_valid("")'), [false]);
  assert.deepEqual(run('x := json.is_valid("  ")'), [false]);
  assert.deepEqual(run('x := json.is_valid("{\\"json\\": \\"ok\\"}")'), [true]);
  assert.deepEqual(run('x := json.is_valid(input)', { input: '1', strict: true }), [false]);
  assert.deepEqual(run('x := json.is_valid("1e40000")'), [true]);
});

test('a bad text is Go\'s message, strict or undefined', () => {
  const bad = (text, message) => {
    assert.deepEqual(unmarshal(text), []);
    assert.throws(() => rego({ query: 'x := json.unmarshal(input)', input: JSON.stringify(text), strict: true }),
      (err) => err.code === 'eval_builtin_error' && err.message === `json.unmarshal: ${message}`);
  };
  bad('', 'unexpected end of JSON input');
  bad('{', 'unexpected end of JSON input');
  bad('}', "invalid character '}' looking for beginning of value");
  bad('plainstring', "invalid character 'p' looking for beginning of value");
  bad('tru', 'unexpected end of JSON input');
  bad('trux', "invalid character 'x' in literal true (expecting 'e')");
  bad('[1,]', "invalid character ']' looking for beginning of value");
  bad('[1 2]', "invalid character '2' after array element");
  bad('{"a" 1}', "invalid character '1' after object key");
  bad('{"a":1 "b":2}', 'invalid character \'"\' after object key:value pair');
  bad('{a:1}', "invalid character 'a' looking for beginning of object key string");
  bad('1 2', "invalid character '2' after top-level value");
  bad('"\\q"', "invalid character 'q' in string escape code");
  bad('"\\u00zz"', "invalid character 'z' in \\u hexadecimal character escape");
  bad('01', "invalid character '1' after top-level value");
  bad('1.', 'unexpected end of JSON input');
  bad('-', 'unexpected end of JSON input');
  bad('1e+', 'unexpected end of JSON input');
});

test('a number past the supported exponent is undefined', () => {
  assert.deepEqual(unmarshal('{"a": 1e2147483648}'), []);
  assert.deepEqual(unmarshal('{"a": [1e40000]}'), []);
  assert.deepEqual(unmarshal('0e999999'), [0]);
});

test('a non-string operand is the type error', () => {
  assert.throws(() => rego({ query: 'x := json.unmarshal(input)', input: '1', strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'json.unmarshal: operand 1 must be string but got number');
});
