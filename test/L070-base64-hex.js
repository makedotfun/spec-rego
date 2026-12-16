// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode, hex.encode,
// .decode (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, which is Go's encoding/base64 and
// encoding/hex over the UTF-8 bytes of the string: padded decoders require their padding, CR and LF are ignored,
// pad bits are not checked, and a failure names Go's byte offset. Decoded bytes that are not valid UTF-8 read as
// one U+FFFD per byte, as Go reads a string of raw bytes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64UrlDecode } from '../src/builtins/base64-hex.js';
import { rego } from '../src/index.js';

const run = (expr, { strict = true, input } = {}) => {
  const out = rego({ modules: [`package test\np := ${expr}`], query: 'data.test.p = x', strict, input });
  return JSON.parse(out).map((row) => row.bindings.x);
};
const call = (fn, s, opts) => run(`${fn}(${JSON.stringify(s)})`, opts);
const fails = (expr, code, message, opts) => {
  assert.throws(() => run(expr, opts), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};
const corrupt = (fn, s, byte) =>
  fails(`${fn}(${JSON.stringify(s)})`, 'eval_builtin_error', `${fn}: illegal base64 data at input byte ${byte}`);

test('base64.encode and .decode over UTF-8 bytes, padding included', () => {
  assert.deepEqual(call('base64.encode', ''), ['']);
  assert.deepEqual(call('base64.encode', 'hello'), ['aGVsbG8=']);
  assert.deepEqual(call('base64.encode', 'subjects?_d'), ['c3ViamVjdHM/X2Q=']);
  assert.deepEqual(call('base64.encode', '>>>'), ['Pj4+']);
  assert.deepEqual(call('base64.encode', 'é'), ['w6k=']);
  assert.deepEqual(call('base64.encode', '\u{1f600}'), ['8J+YgA==']);
  assert.deepEqual(call('base64.decode', ''), ['']);
  assert.deepEqual(call('base64.decode', 'aGVsbG8='), ['hello']);
  assert.deepEqual(call('base64.decode', 'c3ViamVjdHM/X2Q='), ['subjects?_d']);
  assert.deepEqual(call('base64.decode', 'w6k='), ['é']);
  assert.deepEqual(call('base64.decode', '8J+YgA=='), ['\u{1f600}']);
  assert.deepEqual(call('base64.decode', 'YQ=='), ['a']);
  assert.deepEqual(call('base64.decode', 'YWI='), ['ab']);
});

test('base64.decode is Go StdEncoding: padding required, newlines ignored, pad bits unchecked', () => {
  assert.deepEqual(call('base64.decode', 'aGVs\nbG8='), ['hello']);
  assert.deepEqual(call('base64.decode', 'aGVsbG8=\r\n'), ['hello']);
  assert.deepEqual(call('base64.decode', '\r\n'), ['']);
  assert.deepEqual(call('base64.decode', 'aGl='), ['hi']); // non-zero pad bits: Go is not Strict
  corrupt('base64.decode', 'aGk', 0); // missing padding: the final quantum's first byte
  corrupt('base64.decode', 'aGVsbG8', 4);
  corrupt('base64.decode', 'aGk==', 4); // trailing garbage after the padding
  corrupt('base64.decode', 'AA==AA==', 4);
  corrupt('base64.decode', 'ab=', 3); // not enough padding: one past the end
  corrupt('base64.decode', 'ab=c', 2);
  corrupt('base64.decode', 'a===', 1);
  corrupt('base64.decode', '====', 0);
  corrupt('base64.decode', '-_8=', 0); // the URL alphabet is not the standard one
  corrupt('base64.decode', 'aGVs bG8=', 4); // a space is not a newline
  corrupt('base64.decode', 'é', 0); // offsets count UTF-8 bytes
  assert.deepEqual(call('base64.decode', '!', { strict: false }), []); // undefined, not strict
});

test('base64.is_valid is whether StdEncoding decodes the string', () => {
  assert.deepEqual(call('base64.is_valid', 'aGVsbG8='), [true]);
  assert.deepEqual(call('base64.is_valid', ''), [true]);
  assert.deepEqual(call('base64.is_valid', 'aGVsbG8=\n'), [true]);
  assert.deepEqual(call('base64.is_valid', 'abc'), [false]); // unpadded, of invalid length
  assert.deepEqual(call('base64.is_valid', 'aGVsbG8'), [false]);
  assert.deepEqual(call('base64.is_valid', "{'not':'base64'}"), [false]);
  assert.deepEqual(call('base64.is_valid', '-_8='), [false]);
});

test('base64url.encode, .encode_no_pad and .decode, padded or not', () => {
  assert.deepEqual(call('base64url.encode', 'hello'), ['aGVsbG8=']);
  assert.deepEqual(call('base64url.encode', '>>>'), ['Pj4-']);
  assert.deepEqual(call('base64url.encode', '???'), ['Pz8_']);
  assert.deepEqual(call('base64url.encode_no_pad', 'hello'), ['aGVsbG8']);
  assert.deepEqual(call('base64url.encode_no_pad', 'a'), ['YQ']);
  assert.deepEqual(call('base64url.encode_no_pad', ''), ['']);
  assert.deepEqual(call('base64url.decode', 'aGVsbG8='), ['hello']);
  assert.deepEqual(call('base64url.decode', 'aGVsbG8'), ['hello']);
  assert.deepEqual(call('base64url.decode', 'YQ=='), ['a']);
  assert.deepEqual(call('base64url.decode', 'YQ'), ['a']);
  assert.deepEqual(call('base64url.decode', 'Pz8_'), ['???']);
  corrupt('base64url.decode', '+/8=', 0); // the standard alphabet is not the URL one
  corrupt('base64url.decode', 'a', 0);
  corrupt('base64url.decode', 'abc==', 3); // both encodings refuse; the raw one's error stands
});

test('hex.encode and .decode, either case in, lowercase out', () => {
  assert.deepEqual(call('hex.encode', ''), ['']);
  assert.deepEqual(call('hex.encode', 'lorem ipsum'), ['6c6f72656d20697073756d']);
  assert.deepEqual(call('hex.encode', 'é'), ['c3a9']);
  assert.deepEqual(call('hex.encode', '\u{1f600}'), ['f09f9880']);
  assert.deepEqual(call('hex.decode', '6c6f72656d20697073756d'), ['lorem ipsum']);
  assert.deepEqual(call('hex.decode', '6C6F'), ['lo']);
  assert.deepEqual(call('hex.decode', 'c3a9'), ['é']);
  assert.deepEqual(call('hex.decode', ''), ['']);
});

test('hex.decode errors are Go encoding/hex in OPA words', () => {
  const invalid = (s, byte) =>
    fails(`hex.decode(${JSON.stringify(s)})`, 'eval_builtin_error', `hex.decode: encoding/hex: invalid byte: ${byte}`);
  invalid('fghijkl', "U+0067 'g'");
  invalid('zz', "U+007A 'z'");
  invalid('abg', "U+0067 'g'"); // the last byte is checked before the odd length
  invalid('0 ', "U+0020 ' '");
  invalid("0'", "U+0027 '\\''");
  invalid('0\\', "U+005C '\\\\'");
  invalid('0\u0001', 'U+0001'); // not printable: no quoted character
  invalid('é0', "U+00C3 'Ã'"); // the first UTF-8 byte of é
  const odd = (s) =>
    fails(`hex.decode(${JSON.stringify(s)})`, 'eval_builtin_error', 'hex.decode: encoding/hex: odd length hex string');
  odd('abc');
  odd('a');
  assert.deepEqual(call('hex.decode', 'zz', { strict: false }), []);
});

test('decoded bytes that are not valid UTF-8 read as one U+FFFD per byte', () => {
  assert.deepEqual(call('hex.decode', 'ab'), ['\ufffd']);
  assert.deepEqual(call('hex.decode', 'eda080'), ['\ufffd\ufffd\ufffd']); // a surrogate's encoding
  assert.deepEqual(call('hex.decode', 'c080'), ['\ufffd\ufffd']); // overlong
  assert.deepEqual(call('hex.decode', 'e282'), ['\ufffd\ufffd']); // truncated at the end
  assert.deepEqual(call('hex.decode', 'f4908080'), ['\ufffd\ufffd\ufffd\ufffd']); // past U+10FFFF
  assert.deepEqual(run('count(base64.decode("2E84ZuPUd7zfvCZSNEchVpDEIj6PL7JfLpIqyxVG16k="))'), [30]);
});

test('a non-string operand is an eval_type_error naming the builtin', () => {
  for (const fn of ['base64.encode', 'base64.decode', 'base64.is_valid', 'base64url.encode',
    'base64url.encode_no_pad', 'base64url.decode', 'hex.encode', 'hex.decode']) {
    fails(`${fn}(input.x)`, 'eval_type_error', `${fn}: operand 1 must be string but got number`, { input: '{"x":1}' });
  }
});

test('base64UrlDecode answers the bytes, padded or not, or null', () => {
  assert.deepEqual(base64UrlDecode('aGVsbG8='), new Uint8Array([104, 101, 108, 108, 111]));
  assert.deepEqual(base64UrlDecode('aGVsbG8'), new Uint8Array([104, 101, 108, 108, 111]));
  assert.deepEqual(base64UrlDecode(''), new Uint8Array([]));
  assert.deepEqual(base64UrlDecode('-_8='), new Uint8Array([251, 255]));
  assert.equal(base64UrlDecode('+/8='), null);
  assert.equal(base64UrlDecode('a'), null);
  assert.equal(base64UrlDecode('abc=='), null);
});
