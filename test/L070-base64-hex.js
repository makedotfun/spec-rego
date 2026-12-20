// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode. Expected outcomes are OPA v1.23.0's (Go's encoding/base64 and encoding/hex).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};
const bad64 = (expr, byte) => fails(expr, 'eval_builtin_error', `base64.decode: illegal base64 data at input byte ${byte}`);

test('base64.encode and decode round-trip Go\'s vectors', () => {
  const pairs = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='],
    ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy'], ['hello', 'aGVsbG8='], ['subjects?_d', 'c3ViamVjdHM/X2Q='],
    ['é', 'w6k='], ['✓', '4pyT']];
  for (const [plain, coded] of pairs) {
    is(`base64.encode(${JSON.stringify(plain)})`, JSON.stringify(coded));
    is(`base64.decode(${JSON.stringify(coded)})`, JSON.stringify(plain));
  }
  is('base64.decode("Zm9v\\nYmFy")', '"foobar"');
  is('base64.decode("Zm9v\\r\\nYmFy")', '"foobar"');
  is('base64.decode("Zh==")', '"f"');
  is('base64.decode("Zg==\\n")', '"f"');
  is('base64.decode("Zg=\\n=")', '"f"');
});

test('base64.decode refuses corrupt input at Go\'s byte offsets', () => {
  bad64('base64.decode("Zg")', 0);
  bad64('base64.decode("Zm8")', 0);
  bad64('base64.decode("Zm9vYg")', 4);
  bad64('base64.decode("Zg=")', 3);
  bad64('base64.decode("Zm9vYg=")', 7);
  bad64('base64.decode("====")', 0);
  bad64('base64.decode("Z===")', 1);
  bad64('base64.decode("Zg===")', 4);
  bad64('base64.decode("Zg==Zg==")', 4);
  bad64('base64.decode("Zg==\\nZg==")', 5);
  bad64('base64.decode("Zm9v YmFy")', 4);
  bad64('base64.decode("aGVsbG8")', 4);
  bad64('base64.decode("é")', 0);
  bad64('base64.decode("Zé")', 1);
  bad64('base64.decode("Z")', 0);
});

test('base64.is_valid is StdEncoding\'s verdict', () => {
  for (const v of ['', 'Zg==', 'Zm8=', 'Zm9v', 'Zh==', 'Zm9v\nYmFy']) {
    is(`base64.is_valid(${JSON.stringify(v)})`, 'true');
  }
  for (const v of ['abc', 'Zg', 'Zm8', 'aGVsbG8', 'Zg==Zg==', 'w6k', '-_8=', "{'not':'base64'}"]) {
    is(`base64.is_valid(${JSON.stringify(v)})`, 'false');
  }
});

test('base64url encode, encode_no_pad and decode', () => {
  is('base64url.encode("hello")', '"aGVsbG8="');
  is('base64url.encode("subjects?_d")', '"c3ViamVjdHM_X2Q="');
  is('base64url.encode_no_pad("hello")', '"aGVsbG8"');
  is('base64url.encode_no_pad("f")', '"Zg"');
  is('base64url.decode("aGVsbG8=")', '"hello"');
  is('base64url.decode("aGVsbG8")', '"hello"');
  is('base64url.decode("c3ViamVjdHM_X2Q=")', '"subjects?_d"');
  is('base64url.decode("c3ViamVjdHM_X2Q")', '"subjects?_d"');
  is('base64url.decode("Zg")', '"f"');
  is('base64url.decode("")', '""');
  fails('base64url.decode("Zg=")', 'eval_builtin_error',
    'base64url.decode: illegal base64 data at input byte 3');
  fails('base64url.decode("Z")', 'eval_builtin_error',
    'base64url.decode: illegal base64 data at input byte 0');
  fails('base64url.decode("c3ViamVjdHM/X2Q=")', 'eval_builtin_error',
    'base64url.decode: illegal base64 data at input byte 11');
});

test('decoded bytes read as Go reads them: invalid UTF-8 is one U+FFFD a byte', () => {
  is('count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))', '30');
  is('base64.decode("/w==")', '"\ufffd"');
  is('base64.decode("w6k=")', '"é"');
  is('hex.decode("ff")', '"\ufffd"');
  is('hex.decode("c3a9")', '"é"');
  is('hex.decode("eda080")', '"\ufffd\ufffd\ufffd"');
});

test('hex.encode and decode', () => {
  is('hex.encode("lorem ipsum")', '"6c6f72656d20697073756d"');
  is('hex.encode("")', '""');
  is('hex.encode("é")', '"c3a9"');
  is('hex.decode("6c6f72656d20697073756d")', '"lorem ipsum"');
  is('hex.decode("6C6F72656D")', '"lorem"');
  is('hex.decode("")', '""');
  fails('hex.decode("fghijkl")', 'eval_builtin_error',
    "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  fails('hex.decode("zz")', 'eval_builtin_error',
    "hex.decode: encoding/hex: invalid byte: U+007A 'z'");
  fails('hex.decode("abc")', 'eval_builtin_error', 'hex.decode: encoding/hex: odd length hex string');
  fails('hex.decode("abg")', 'eval_builtin_error',
    "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  fails('hex.decode("0\\n")', 'eval_builtin_error',
    'hex.decode: encoding/hex: invalid byte: U+000A');
});

test('a non-string operand is a type error', () => {
  fails('base64.encode(input)', 'eval_type_error',
    'base64.encode: operand 1 must be string but got number', '1');
  fails('hex.decode(input)', 'eval_type_error',
    'hex.decode: operand 1 must be string but got boolean', 'true');
  fails('base64.is_valid(input)', 'eval_type_error',
    'base64.is_valid: operand 1 must be string but got null', 'null');
});
