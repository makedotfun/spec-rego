// L070-base64-hex: base64/base64url/hex encoding builtins (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0 (v1/topdown/encoding.go over Go's encoding/base64, encoding/hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalExpr = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((r) => r.expressions[0].value);

function assertBuiltinError(query, message) {
  assert.throws(() => rego({ query, strict: true }), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, 'eval_builtin_error');
    assert.equal(err.message, message);
    return true;
  });
}

test('base64 encode/decode/is_valid', () => {
  assert.deepEqual(evalExpr('base64.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(evalExpr('base64.encode("")'), ['']);
  assert.deepEqual(evalExpr('base64.encode("subjects?_d")'), ['c3ViamVjdHM/X2Q=']);
  assert.deepEqual(evalExpr('base64.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(evalExpr('base64.decode("aGVs\\nbG8=")'), ['hello']);
  assert.deepEqual(evalExpr('base64.is_valid("aGVsbG8=")'), [true]);
  assert.deepEqual(evalExpr('base64.is_valid("aGVsbG8")'), [false]);
  assert.deepEqual(evalExpr('base64.is_valid("!!")'), [false]);
  assertBuiltinError('base64.decode("aGVsbG8")', 'base64.decode: illegal base64 data at input byte 4');
  assertBuiltinError('base64.decode("aGVsbG8*")', 'base64.decode: illegal base64 data at input byte 7');
});

test('base64url encode/encode_no_pad/decode, padded or not', () => {
  assert.deepEqual(evalExpr('base64url.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(evalExpr('base64url.encode_no_pad("hello")'), ['aGVsbG8']);
  assert.deepEqual(evalExpr('base64url.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(evalExpr('base64url.decode("aGVsbG8")'), ['hello']);
  assert.deepEqual(evalExpr('base64url.encode("subjects?_d")'), ['c3ViamVjdHM_X2Q=']);
});

test('hex encode/decode and Go error messages', () => {
  assert.deepEqual(evalExpr('hex.encode("lorem ipsum")'), ['6c6f72656d20697073756d']);
  assert.deepEqual(evalExpr('hex.decode("6c6f72656d20697073756d")'), ['lorem ipsum']);
  assert.deepEqual(evalExpr('hex.decode("6C6F")'), ['lo']);
  assertBuiltinError('hex.decode("6g")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  assertBuiltinError('hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string');
});

test('UTF-8 bytes in strings, invalid bytes become U+FFFD', () => {
  assert.deepEqual(evalExpr('base64.encode("é")'), ['w6k=']);
  assert.deepEqual(evalExpr('hex.encode("é")'), ['c3a9']);
  assert.deepEqual(evalExpr('hex.decode("c3a9")'), ['é']);
  assert.deepEqual(evalExpr('hex.decode("ff")'), ['�']);
  assert.deepEqual(evalExpr('base64.decode("/w==")'), ['�']);
});
