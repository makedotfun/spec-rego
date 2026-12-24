// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (Go's encoding/base64 and encoding/hex over UTF-8 bytes). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;

function builtinError(query, message, input = '{}') {
  assert.throws(() => run(query, { strict: true, input }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('base64 encode and decode, padded', () => {
  assert.equal(value('x := base64.encode("hello")'), 'aGVsbG8=');
  assert.equal(value('x := base64.encode("subjects?_d")'), 'c3ViamVjdHM/X2Q=');
  assert.equal(value('x := base64.encode("")'), '');
  assert.equal(value('x := base64.decode("aGVsbG8=")'), 'hello');
  assert.equal(value('x := base64.decode("c3ViamVjdHM/X2Q=")'), 'subjects?_d');
  assert.equal(value('x := base64.decode("YQ==")'), 'a');
  assert.equal(value('x := base64.decode("YWI=")'), 'ab');
});

test('base64url encode, encode_no_pad and decode with or without padding', () => {
  assert.equal(value('x := base64url.encode("hello")'), 'aGVsbG8=');
  assert.equal(value('x := base64url.encode_no_pad("hello")'), 'aGVsbG8');
  assert.equal(value('x := base64url.decode("aGVsbG8=")'), 'hello');
  assert.equal(value('x := base64url.decode("aGVsbG8")'), 'hello');
  assert.equal(value('x := base64url.encode("subjects?_d")'), 'c3ViamVjdHM_X2Q=');
  // OPA appends '=' to a multiple of four bytes before URLEncoding reads the text.
  assert.equal(value('x := base64url.decode("YQ=")'), 'a');
  assert.equal(value('x := base64url.decode("YWI")'), 'ab');
  builtinError('x := base64url.decode("Y")', 'base64url.decode: illegal base64 data at input byte 1');
  builtinError('x := base64url.decode("YQ\\n")', 'base64url.decode: illegal base64 data at input byte 4');
});

test('base64.is_valid is whether the padded standard encoding decodes', () => {
  assert.equal(value('x := base64.is_valid("aGVsbG8=")'), true);
  assert.equal(value('x := base64.is_valid("")'), true);
  assert.equal(value('x := base64.is_valid("aGVsbG8")'), false);
  assert.equal(value('x := base64.is_valid("====")'), false);
  // OPA first requires a byte length that is a multiple of four, CR and LF included.
  assert.equal(value('x := base64.is_valid("aGVsbG8=\\n")'), false);
  assert.equal(value('x := base64.is_valid("YWI=\\n\\n\\n\\n")'), true);
});

test('hex encode and decode', () => {
  assert.equal(value('x := hex.encode("lorem ipsum")'), '6c6f72656d20697073756d');
  assert.equal(value('x := hex.decode("6c6f72656d20697073756d")'), 'lorem ipsum');
  assert.equal(value('x := hex.decode("4A4B")'), 'JK');
});

test('UTF-8 bytes in strings, invalid bytes one U+FFFD each', () => {
  assert.equal(value('x := base64.encode("héllo")'), 'aMOpbGxv');
  assert.equal(value('x := count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))'), 30);
});

test('decode failures are Go errors, undefined without strict', () => {
  assert.equal(run('x := base64.decode("aGVsbG8")'), '[]');
  builtinError('x := base64.decode("aGVsbG8")', 'base64.decode: illegal base64 data at input byte 4');
  builtinError('x := base64.decode("a!bc")', 'base64.decode: illegal base64 data at input byte 1');
  builtinError('x := hex.decode("6g")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  builtinError('x := hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string');
  // An invalid last byte of an odd-length text is reported before the odd length.
  builtinError('x := hex.decode("abg")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  builtinError('x := hex.decode("g")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
});
