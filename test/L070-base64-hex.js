// L070-base64-hex: base64, base64url and hex builtins.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { base64UrlDecode } from '../src/builtins/base64-hex.js';
const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);

test('base64 encode/decode, standard alphabet with padding', () => {
  assert.deepEqual(run('x = base64.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(run('x = base64.encode("")'), ['']);
  assert.deepEqual(run('x = base64.encode("f")'), ['Zg==']);
  assert.deepEqual(run('x = base64.encode("fo")'), ['Zm8=']);
  assert.deepEqual(run('x = base64.encode("foo")'), ['Zm9v']);
  assert.deepEqual(run('x = base64.encode("subjects?_d")'), ['c3ViamVjdHM/X2Q=']);
  assert.deepEqual(run('x = base64.encode("héllo 😀")'), ['aMOpbGxvIPCfmIA=']);
  assert.deepEqual(run('x = base64.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(run('x = base64.decode("Zg==")'), ['f']);
  assert.deepEqual(run('x = base64.decode("Zm8=")'), ['fo']);
  assert.deepEqual(run('x = base64.decode("aGVs\\nbG8=")'), ['hello']);
  assert.deepEqual(run('x = base64.decode("aGVs\\r\\nbG8=\\n")'), ['hello']);
  assert.deepEqual(run('x = base64.decode("/w==")'), ['�']);
  assert.deepEqual(run('x = base64.decode("")'), ['']);
});

test('base64 decode errors are Go CorruptInputError offsets', () => {
  for (const bad of ['aGVsbG8', 'abc', 'a', 'ab=c', 'YQ=A', 'Y===', '====', 'aGVsbG8!',
    'aGVs bG8=', '-_8=', 'YQ==YQ==']) {
    assert.deepEqual(run(`x = base64.decode(${JSON.stringify(bad)})`), [], bad);
  }
  assert.throws(
    () => run('x = base64.decode("aGVsbG8!")', { strict: true }),
    (e) => e.code === 'eval_builtin_error'
      && e.message === 'base64.decode: illegal base64 data at input byte 7',
  );
  assert.throws(
    () => run('x = base64.decode("aGVsbG8")', { strict: true }),
    (e) => e.message === 'base64.decode: illegal base64 data at input byte 4',
  );
  assert.throws(
    () => run('x = base64.encode(input)', { strict: true, input: '1' }),
    (e) => e.code === 'eval_type_error'
      && e.message === 'base64.encode: operand 1 must be string but got number',
  );
});

test('base64.is_valid requires the padded standard form', () => {
  assert.deepEqual(run('x = base64.is_valid("aGVsbG8=")'), [true]);
  assert.deepEqual(run('x = base64.is_valid("")'), [true]);
  assert.deepEqual(run('x = base64.is_valid("aGVs\\nbG8=")'), [true]);
  assert.deepEqual(run('x = base64.is_valid("abc")'), [false]);
  assert.deepEqual(run('x = base64.is_valid("aGVsbG8")'), [false]);
  assert.deepEqual(run('x = base64.is_valid("{\'not\':\'base64\'}")'), [false]);
  assert.deepEqual(run('x = base64.is_valid("-_8=")'), [false]);
});

test('base64url encode, encode_no_pad and decode either form', () => {
  assert.deepEqual(run('x = base64url.encode("hello")'), ['aGVsbG8=']);
  assert.deepEqual(run('x = base64url.encode_no_pad("hello")'), ['aGVsbG8']);
  assert.deepEqual(run('x = base64url.encode("subjects?_d")'), ['c3ViamVjdHM_X2Q=']);
  assert.deepEqual(run('x = base64url.encode_no_pad("f")'), ['Zg']);
  assert.deepEqual(run('x = base64url.decode("aGVsbG8=")'), ['hello']);
  assert.deepEqual(run('x = base64url.decode("aGVsbG8")'), ['hello']);
  assert.deepEqual(run('x = base64url.decode("Zg")'), ['f']);
  assert.deepEqual(run('x = base64url.decode("Zm8")'), ['fo']);
  assert.deepEqual(run('x = base64url.decode("-_8=")'), ['��']);
  assert.deepEqual(run('x = base64url.decode("c3ViamVjdHM/X2Q=")'), []);
  assert.deepEqual(run('x = base64url.decode("a")'), []);
  assert.deepEqual(run('x = base64url.decode("ab=c")'), []);
  assert.deepEqual([...base64UrlDecode('aGVsbG8')], [...Buffer.from('hello')]);
  assert.deepEqual([...base64UrlDecode('aGVsbG8=')], [...Buffer.from('hello')]);
  assert.equal(base64UrlDecode('a!'), null);
  assert.equal(base64UrlDecode('ab=c'), null);
});

test('hex encode/decode with Go errors', () => {
  assert.deepEqual(run('x = hex.encode("lorem ipsum")'), ['6c6f72656d20697073756d']);
  assert.deepEqual(run('x = hex.encode("")'), ['']);
  assert.deepEqual(run('x = hex.encode("é")'), ['c3a9']);
  assert.deepEqual(run('x = hex.decode("6c6f72656d20697073756d")'), ['lorem ipsum']);
  assert.deepEqual(run('x = hex.decode("6C6F")'), ['lo']);
  assert.deepEqual(run('x = hex.decode("c3a9")'), ['é']);
  assert.deepEqual(run('x = hex.decode("ff")'), ['�']);
  assert.deepEqual(run('x = hex.decode("")'), ['']);
  assert.throws(
    () => run('x = hex.decode("fghijkl")', { strict: true }),
    (e) => e.code === 'eval_builtin_error'
      && e.message === "hex.decode: encoding/hex: invalid byte: U+0067 'g'",
  );
  assert.throws(
    () => run('x = hex.decode("abc")', { strict: true }),
    (e) => e.message === 'hex.decode: encoding/hex: odd length hex string',
  );
  assert.throws(
    () => run('x = hex.decode("abz")', { strict: true }),
    (e) => e.message === "hex.decode: encoding/hex: invalid byte: U+007A 'z'",
  );
  assert.deepEqual(run('x = hex.decode("zz")'), []);
});

test('round trips over varied text', () => {
  const samples = ['', 'f', 'fo', 'foo', 'hello world', 'héllo 😀', '\u0000\u0001\u00ff', '???>>>'];
  for (const s of samples) {
    const lit = JSON.stringify(s);
    assert.deepEqual(run(`x = base64.decode(base64.encode(${lit}))`), [s], s);
    assert.deepEqual(run(`x = base64url.decode(base64url.encode_no_pad(${lit}))`), [s], s);
    assert.deepEqual(run(`x = hex.decode(hex.encode(${lit}))`), [s], s);
  }
});
