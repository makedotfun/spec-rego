// L070-base64-hex: base64, base64url and hex builtins (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: Go's encoding/base64 and encoding/hex over UTF-8 bytes, Go's error messages under
// eval_builtin_error, and decoded invalid UTF-8 read byte by byte as U+FFFD.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);

test('base64 encode, decode and is_valid', () => {
  assert.deepEqual(bound('x := base64.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(bound('x := base64.encode("subjects?_d")'), ['c3ViamVjdHM/X2Q=']);
  assert.deepEqual(bound('x := base64.encode("")'), ['']);
  assert.deepEqual(bound('x := base64.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(bound('x := base64.decode("c3ViamVjdHM/X2Q=")'), ['subjects?_d']);
  assert.deepEqual(bound('x := base64.is_valid("aGVsbG8=")'), [true]);
  assert.deepEqual(bound(`x := base64.is_valid("{'not':'base64'}")`), [false]);
  assert.deepEqual(bound('x := base64.is_valid("abc")'), [false]);
  assert.deepEqual(bound('x := base64.is_valid("")'), [true]);
  // Invalid UTF-8 bytes decode to one U+FFFD each.
  assert.deepEqual(bound('x := count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))'), [30]);
});

test('base64url encode, encode_no_pad and decode padded or not', () => {
  assert.deepEqual(bound('x := base64url.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(bound('x := base64url.encode_no_pad("hello")'), ['aGVsbG8']);
  assert.deepEqual(bound('x := base64url.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(bound('x := base64url.decode("aGVsbG8")'), ['hello']);
  assert.deepEqual(bound('x := base64url.encode("subjects?_d")'), ['c3ViamVjdHM_X2Q=']);
  assert.deepEqual(bound('x := base64url.decode("c3ViamVjdHM_X2Q")'), ['subjects?_d']);
});

test('hex encode and decode', () => {
  assert.deepEqual(bound('x := hex.encode("lorem ipsum")'), ['6c6f72656d20697073756d']);
  assert.deepEqual(bound('x := hex.decode("6c6f72656d20697073756d")'), ['lorem ipsum']);
  assert.deepEqual(bound('x := hex.decode("4A4B")'), ['JK']);
  assert.deepEqual(bound('x := hex.encode("")'), ['']);
  assert.deepEqual(bound('x := hex.decode("")'), ['']);
});

test('malformed input errors strictly and is undefined otherwise', () => {
  assert.deepEqual(bound('x := base64.decode("aGVsbG8")'), []);
  assert.deepEqual(bound('x := hex.decode("abc")'), []);
  assert.throws(() => rego({ query: 'x := hex.decode("fghijkl")', strict: true }), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: "hex.decode: encoding/hex: invalid byte: U+0067 'g'",
  });
  assert.throws(() => rego({ query: 'x := hex.decode("abc")', strict: true }), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'hex.decode: encoding/hex: odd length hex string',
  });
  assert.throws(() => rego({ query: 'x := base64.decode("{not}")', strict: true }), {
    name: 'RegoError', code: 'eval_builtin_error',
    message: 'base64.decode: illegal base64 data at input byte 0',
  });
});

test('a wrong operand errors strictly and is undefined otherwise', () => {
  assert.deepEqual(bound('x := base64.encode(input.foo)', { input: '{"foo":5}' }), []);
  assert.throws(() => rego({ query: 'x := base64.encode(input.foo)', input: '{"foo":5}', strict: true }), {
    name: 'RegoError',
    code: 'eval_type_error',
    message: 'base64.encode: operand 1 must be string but got number',
  });
});
