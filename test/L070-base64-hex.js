// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode. Expected outcomes are OPA v1.23.0's (Go's encoding/base64 and encoding/hex over UTF-8 bytes).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};
const builtinFails = (expr, message) => fails(expr, 'eval_builtin_error', message);

test('base64 encode and decode, padded standard alphabet', () => {
  is('base64.encode("hello")', '"aGVsbG8="');
  is('base64.encode("there")', '"dGhlcmU="');
  is('base64.encode("subjects?_d")', '"c3ViamVjdHM/X2Q="');
  is('base64.decode("aGVsbG8=")', '"hello"');
  is('base64.decode("dGhlcmU=")', '"there"');
  is('base64.decode("c3ViamVjdHM/X2Q=")', '"subjects?_d"');
  is('base64.encode("")', '""');
  is('base64.decode("")', '""');
  is('base64.encode("f")', '"Zg=="');
  is('base64.encode("fo")', '"Zm8="');
  is('base64.encode("foo")', '"Zm9v"');
  is('base64.encode("foobar")', '"Zm9vYmFy"');
  // The string's UTF-8 bytes are encoded.
  is('base64.encode("héllo")', '"aMOpbGxv"');
  is('base64.encode("你好")', '"5L2g5aW9"');
  is('base64.decode("5L2g5aW9")', '"你好"');
  is('base64.encode("😀")', '"8J+YgA=="');
});

test('base64.is_valid is whether the standard decoder accepts the string', () => {
  is('base64.is_valid("aGVsbG8=")', 'true');
  is("base64.is_valid(\"{'not':'base64'}\")", 'false');
  is('base64.is_valid("abc")', 'false');
  is('base64.is_valid("")', 'true');
  is('base64.is_valid("aGVsbG8")', 'false');
  is('base64.is_valid("ab==")', 'true');
  is('base64.is_valid("ab=")', 'false');
  is('base64.is_valid("-_8=")', 'false');
  is('base64.is_valid("aGVs\\nbG8=")', 'true');
});

test('base64url encode, encode_no_pad and decode with or without padding', () => {
  is('base64url.encode("hello")', '"aGVsbG8="');
  is('base64url.encode("there")', '"dGhlcmU="');
  is('base64url.encode_no_pad("hello")', '"aGVsbG8"');
  is('base64url.encode_no_pad("there")', '"dGhlcmU"');
  is('base64url.decode("aGVsbG8=")', '"hello"');
  is('base64url.decode("aGVsbG8")', '"hello"');
  is('base64url.encode("😀")', '"8J-YgA=="');
  is('base64url.encode_no_pad("😀")', '"8J-YgA"');
  is('base64url.decode("8J-YgA")', '"😀"');
  is('base64url.decode("ab")', '"i"');
  is('base64url.decode("")', '""');
});

test('hex encode is lowercase, decode takes either case', () => {
  is('hex.encode("lorem ipsum")', '"6c6f72656d20697073756d"');
  is('hex.decode("6c6f72656d20697073756d")', '"lorem ipsum"');
  is('hex.decode("6C6F")', '"lo"');
  is('hex.encode("")', '""');
  is('hex.decode("")', '""');
  is('hex.encode("héllo")', '"68c3a96c6c6f"');
  is('hex.decode("f09f9880")', '"😀"');
});

test('decoded bytes that are not UTF-8 read as one U+FFFD per bad byte', () => {
  is('count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))', '30');
  is('count(hex.decode("fffe"))', '2');
  is('count(hex.decode("eda080"))', '3');
  is('count(base64.decode("/w=="))', '1');
});

test('newlines are ignored, other stray bytes fail at their byte offset', () => {
  is('base64.decode("aGVs\\nbG8=")', '"hello"');
  is('base64.decode("aGVsbG8=\\r\\n")', '"hello"');
  is('base64.decode("ab=\\n=")', '"i"');
  builtinFails('base64.decode("aGVs bG8=")', 'base64.decode: illegal base64 data at input byte 4');
  builtinFails('base64.decode("-_8=")', 'base64.decode: illegal base64 data at input byte 0');
  builtinFails('base64url.decode("+/8=")', 'base64url.decode: illegal base64 data at input byte 0');
});

test('padding must complete the last quantum; spare bits are masked', () => {
  is('base64.decode("QR==")', '"A"');
  builtinFails('base64.decode("aGVsbG8")', 'base64.decode: illegal base64 data at input byte 4');
  builtinFails('base64.decode("ab=")', 'base64.decode: illegal base64 data at input byte 3');
  builtinFails('base64.decode("aGk==")', 'base64.decode: illegal base64 data at input byte 4');
  builtinFails('base64.decode("=abc")', 'base64.decode: illegal base64 data at input byte 0');
  builtinFails('base64.decode("ab=c")', 'base64.decode: illegal base64 data at input byte 2');
  builtinFails('base64url.decode("a")', 'base64url.decode: illegal base64 data at input byte 1');
  builtinFails('base64url.decode("aGVsbG8==")', 'base64url.decode: illegal base64 data at input byte 8');
});

test('hex failures are Go\'s encoding/hex messages', () => {
  builtinFails('hex.decode("fghijkl")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'");
  builtinFails('hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string');
  builtinFails('hex.decode("abz")', "hex.decode: encoding/hex: invalid byte: U+007A 'z'");
  builtinFails('hex.decode("ab\\ncd")', 'hex.decode: encoding/hex: invalid byte: U+000A');
});

test('a non-string operand is a type error, is_valid included', () => {
  for (const name of ['base64.encode', 'base64.decode', 'base64.is_valid', 'base64url.encode',
    'base64url.encode_no_pad', 'base64url.decode', 'hex.encode', 'hex.decode']) {
    fails(`${name}(input)`, 'eval_type_error', `${name}: operand 1 must be string but got number`, '42');
  }
});
