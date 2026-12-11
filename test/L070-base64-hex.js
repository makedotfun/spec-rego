// L070-base64-hex: base64/hex builtins over UTF-8 bytes (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's (Go encoding/base64 and encoding/hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, strict: true, ...extra });
const value = (query) => JSON.parse(run(query))[0].expressions[0].value;

function builtinError(query, message) {
  assert.throws(() => run(query), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('base64 encodes and decodes, padding included', () => {
  assert.equal(value('base64.encode("")'), '');
  assert.equal(value('base64.encode("f")'), 'Zg==');
  assert.equal(value('base64.encode("fo")'), 'Zm8=');
  assert.equal(value('base64.encode("foo")'), 'Zm9v');
  assert.equal(value('base64.encode("hello world")'), 'aGVsbG8gd29ybGQ=');
  assert.equal(value('base64.decode("aGVsbG8gd29ybGQ=")'), 'hello world');
  assert.equal(value('base64.decode("")'), '');
  assert.equal(value('base64.decode("Zg==")'), 'f');
  assert.equal(value('base64.decode("Zm8=")'), 'fo');
});

test('base64 works on UTF-8 bytes', () => {
  assert.equal(value('base64.encode("敏总")'), '5pWP5oC7');
  assert.equal(value('base64.decode("5pWP5oC7")'), '敏总');
  assert.equal(value('hex.encode("敏")'), 'e6958f');
  assert.equal(value('hex.decode("e6958f")'), '敏');
});

test('base64 decode ignores carriage returns and newlines, as Go does', () => {
  assert.equal(value('base64.decode("aGVs\\nbG8=")'), 'hello');
  assert.equal(value('base64.decode("aGVsbG8=\\r\\n")'), 'hello');
  assert.equal(value('base64.is_valid("aGVs\\nbG8=")'), true);
});

test('base64.is_valid', () => {
  assert.equal(value('base64.is_valid("aGVsbG8=")'), true);
  assert.equal(value('base64.is_valid("")'), true);
  assert.equal(value('base64.is_valid("aGVsbG8")'), false);
  assert.equal(value('base64.is_valid("aGVsbG8!")'), false);
  assert.equal(JSON.parse(run('base64.is_valid(input)', { input: '1' }))[0].expressions[0].value, false);
  assert.equal(JSON.parse(run('base64.is_valid(input)', { input: 'null' }))[0].expressions[0].value, false);
});

test('base64 decode errors carry Go offsets', () => {
  builtinError('base64.decode("!")', 'base64.decode: illegal base64 data at input byte 0');
  builtinError('base64.decode("QUJD!")', 'base64.decode: illegal base64 data at input byte 4');
  builtinError('base64.decode("QQ")', 'base64.decode: illegal base64 data at input byte 0');
  builtinError('base64.decode("QQ=Q")', 'base64.decode: illegal base64 data at input byte 2');
  builtinError('base64.decode("QQ==Q")', 'base64.decode: illegal base64 data at input byte 4');
  builtinError('base64.decode("QQ=")', 'base64.decode: illegal base64 data at input byte 3');
  builtinError('base64.decode("=QQ=")', 'base64.decode: illegal base64 data at input byte 0');
});

test('base64url alphabet, padded and not', () => {
  assert.equal(value('base64url.encode("\\ufffd")'), '77-9');
  assert.equal(value('base64.encode("\\ufffd")'), '77+9');
  assert.equal(value('base64url.encode("f")'), 'Zg==');
  assert.equal(value('base64url.encode_no_pad("f")'), 'Zg');
  assert.equal(value('base64url.encode_no_pad("fo")'), 'Zm8');
  assert.equal(value('base64url.decode("Zg==")'), 'f');
  assert.equal(value('base64url.decode("Zg")'), 'f');
  assert.equal(value('base64url.decode("Zm8")'), 'fo');
  assert.equal(value('base64url.decode("77-9")'), '\ufffd');
});

test('base64url decode errors', () => {
  builtinError('base64url.decode("Z")', 'base64url.decode: illegal base64url string: Z');
  builtinError('base64url.decode("77+9")', 'base64url.decode: illegal base64 data at input byte 2');
});

test('hex encodes lower-case and decodes either case', () => {
  assert.equal(value('hex.encode("")'), '');
  assert.equal(value('hex.encode("hello")'), '68656c6c6f');
  assert.equal(value('hex.decode("68656C6C6F")'), 'hello');
  assert.equal(value('hex.decode("")'), '');
});

test('hex decode errors are Go words', () => {
  builtinError('hex.decode("zz")', "hex.decode: encoding/hex: invalid byte: U+007A 'z'");
  builtinError('hex.decode("6g")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  builtinError('hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string');
});

test('a non-string operand is a type error', () => {
  assert.throws(() => run('base64.encode(input)', { input: '1' }), (err) => {
    assert.deepEqual(
      [err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'base64.encode: operand 1 must be string but got number'],
    );
    return true;
  });
});
