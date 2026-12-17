// L070-base64-hex: base64/base64url/hex encode and decode over UTF-8 bytes, Go's decoder offsets and
// hex errors, invalid UTF-8 reading as U+FFFD per byte.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64UrlDecode } from '../src/builtins/base64-hex.js';
import { rego } from '../src/index.js';

const value = (call, extra = {}) => JSON.parse(rego({ query: `x := ${call}`, strict: true, ...extra }))[0].bindings.x;
const quoted = (s) => JSON.stringify(s);
const call = (name, s) => value(`${name}(${quoted(s)})`);

function errorOf(name, s) {
  try {
    call(name, s);
  } catch (err) {
    return `${err.code}: ${err.message}`;
  }
  return 'no error';
}

test('encode: alphabets, padding, empty and UTF-8', () => {
  const vectors = [['', ''], ['f', 'Zg=='], ['fo', 'Zm8='], ['foo', 'Zm9v'], ['foob', 'Zm9vYg=='],
    ['fooba', 'Zm9vYmE='], ['foobar', 'Zm9vYmFy']];
  for (const [plain, coded] of vectors) assert.equal(call('base64.encode', plain), coded);
  assert.equal(call('base64.encode', 'subjects?_d'), 'c3ViamVjdHM/X2Q=');
  assert.equal(call('base64url.encode', 'subjects?_d'), 'c3ViamVjdHM_X2Q=');
  assert.equal(call('base64url.encode_no_pad', 'subjects?_d'), 'c3ViamVjdHM_X2Q');
  assert.equal(call('base64url.encode', 'hello'), 'aGVsbG8=');
  assert.equal(call('base64url.encode_no_pad', 'hello'), 'aGVsbG8');
  assert.equal(call('base64.encode', 'héllo😀'), 'aMOpbGxv8J+YgA==');
  assert.equal(call('base64url.encode_no_pad', 'héllo😀'), 'aMOpbGxv8J-YgA');
  assert.equal(call('hex.encode', 'lorem ipsum'), '6c6f72656d20697073756d');
  assert.equal(call('hex.encode', 'héllo😀'), '68c3a96c6c6ff09f9880');
  assert.equal(call('hex.encode', ''), '');
  assert.equal(call('hex.encode', '\u0000a'), '0061');
});

test('decode: padded, raw, newlines ignored, trailing bits unchecked', () => {
  assert.equal(call('base64.decode', 'aGVsbG8='), 'hello');
  assert.equal(call('base64.decode', ''), '');
  assert.equal(call('base64.decode', '\r\n'), '');
  assert.equal(call('base64.decode', 'aGVs\r\nbG8='), 'hello');
  assert.equal(call('base64.decode', 'YQ==\n'), 'a');
  assert.equal(call('base64.decode', 'YQ=\n='), 'a');
  assert.equal(call('base64.decode', 'YR=='), 'a');
  assert.equal(call('base64.decode', 'YWJ='), 'ab');
  assert.equal(call('base64url.decode', 'aGVsbG8='), 'hello');
  assert.equal(call('base64url.decode', 'aGVsbG8'), 'hello');
  assert.equal(call('base64url.decode', 'Pz8_'), '???');
  assert.equal(call('base64url.decode', 'YQ'), 'a');
  assert.equal(call('base64url.decode', 'YWI'), 'ab');
  assert.equal(call('hex.decode', '6C6f72656D'), 'lorem');
  assert.equal(call('hex.decode', ''), '');
});

test('decoded bytes read as Go ranges over them: U+FFFD per invalid byte', () => {
  assert.equal(call('hex.decode', 'ff'), '\uFFFD');
  assert.equal(call('hex.decode', 'c3a9'), 'é');
  assert.equal(call('hex.decode', 'c3'), '\uFFFD');
  assert.equal(call('hex.decode', 'c328'), '\uFFFD(');
  assert.equal(call('hex.decode', 'c0af'), '\uFFFD\uFFFD');
  assert.equal(call('hex.decode', 'eda080'), '\uFFFD\uFFFD\uFFFD');
  assert.equal(call('hex.decode', 'f4908080'), '\uFFFD\uFFFD\uFFFD\uFFFD');
  assert.equal(call('hex.decode', 'e0a080'), '\u0800');
  assert.equal(call('hex.decode', 'f09f9880'), '😀');
  assert.equal(call('base64.decode', '//79'), '\uFFFD\uFFFD\uFFFD');
  assert.equal(call('hex.decode', 'FF00c3a9'), '\uFFFD\u0000é');
});

test('base64.is_valid answers false rather than erroring on bad data', () => {
  for (const s of ['', 'YQ==', 'YWI=', 'YWJj', 'YR==', 'YQ==\n', 'aGVs\nbG8=']) {
    assert.equal(call('base64.is_valid', s), true, s);
  }
  for (const s of ['YQ', 'YQ=', 'abc', '-_', 'Y Q==', '====', 'YQ==A', '{not:base64}']) {
    assert.equal(call('base64.is_valid', s), false, s);
  }
});

test('base64 decode errors carry Go CorruptInputError offsets in input bytes', () => {
  const cases = [['!', 0], ['Y!', 1], ['Y', 0], ['YQ', 0], ['YWI', 0], ['YWJjYQ', 4], ['YQ=', 3],
    ['YQ=\n', 4], ['YQ=A', 2], ['YQ=\nA', 3], ['YQ==A', 4], ['=YQ=', 0], ['Y===', 1], ['YW=J', 2],
    ['YWJj=', 4], ['é', 0], ['YQ==é', 4], ['\nYQ', 1], ['aGVsbG8', 4]];
  for (const [s, at] of cases) {
    const want = `eval_builtin_error: base64.decode: illegal base64 data at input byte ${at}`;
    assert.equal(errorOf('base64.decode', s), want, s);
  }
  assert.equal(errorOf('base64url.decode', 'YQ='),
    'eval_builtin_error: base64url.decode: illegal base64 data at input byte 3');
  assert.equal(errorOf('base64url.decode', 'YQ==A'),
    'eval_builtin_error: base64url.decode: illegal base64 data at input byte 4');
  assert.equal(errorOf('base64url.decode', 'Pz8/'),
    'eval_builtin_error: base64url.decode: illegal base64 data at input byte 3');
  assert.equal(rego({ query: 'x := base64.decode("!")' }), '[]');
});

test('hex decode errors are Go invalid-byte and odd-length errors', () => {
  const invalid = (s, byte) => assert.equal(errorOf('hex.decode', s),
    `eval_builtin_error: hex.decode: encoding/hex: invalid byte: ${byte}`, s);
  invalid('fghijkl', "U+0067 'g'");
  invalid('abg', "U+0067 'g'");
  invalid('g', "U+0067 'g'");
  invalid("a'", "U+0027 '\\''");
  invalid('a\\', "U+005C '\\\\'");
  invalid('a\u0000', 'U+0000');
  invalid('a\u007f', 'U+007F');
  invalid('é0', "U+00C3 'Ã'");
  assert.equal(errorOf('hex.decode', 'abc'),
    'eval_builtin_error: hex.decode: encoding/hex: odd length hex string');
  assert.equal(errorOf('hex.decode', 'a'),
    'eval_builtin_error: hex.decode: encoding/hex: odd length hex string');
});

test('a non-string operand is the operand type error, is_valid included', () => {
  for (const name of ['base64.encode', 'base64.decode', 'base64.is_valid', 'base64url.encode',
    'base64url.encode_no_pad', 'base64url.decode', 'hex.encode', 'hex.decode']) {
    assert.throws(
      () => value(`${name}(input)`, { input: '1' }),
      (err) => err.code === 'eval_type_error'
        && err.message === `${name}: operand 1 must be string but got number`,
      name,
    );
  }
});

test('round trips and the base64UrlDecode export', () => {
  for (let n = 0; n <= 20; n += 1) {
    const plain = [...'xÿ😀?/'.repeat(5)].slice(0, n).join('');
    assert.equal(call('base64.decode', call('base64.encode', plain)), plain);
    assert.equal(call('base64url.decode', call('base64url.encode_no_pad', plain)), plain);
    assert.equal(call('hex.decode', call('hex.encode', plain)), plain);
  }
  assert.deepEqual([...base64UrlDecode('aGVsbG8=')], [...'hello'].map((c) => c.charCodeAt(0)));
  assert.deepEqual([...base64UrlDecode('aGVsbG8')], [...'hello'].map((c) => c.charCodeAt(0)));
  assert.deepEqual([...base64UrlDecode('-_8')], [251, 255]);
  assert.deepEqual([...base64UrlDecode('')], []);
  assert.equal(base64UrlDecode('YQ='), null);
  assert.equal(base64UrlDecode('!'), null);
});
