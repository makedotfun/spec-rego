// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 in plain JavaScript (DESIGN.md "Leaves", L086-hashes).
// Expected outcomes are OPA v1.23.0's: every value below was checked against `opa eval` (75 cases, value for value,
// including the strict/non-strict builtin errors), and the million-'a' vectors against hashlib.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { digest } from '../src/builtins/hashes.js';
import { hexOf, utf8Bytes } from '../src/builtins/hashes/utf8.js';

const run = (query, extra = {}) => rego({ query, ...extra });

/** The canonical result text of a one-expression query whose value is `value`. */
function expect(query, value) {
  assert.equal(run(query), JSON.stringify([{ expressions: [{ text: query, value }] }]));
}

function compileError(query, message) {
  assert.throws(() => rego({ query }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'rego_type_error', message]);
    return true;
  });
}

function strictError(query, input, message) {
  assert.throws(() => rego({ query, input, strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_type_error', message]);
    return true;
  });
}

test('known vectors: empty, abc and the fox sentence', () => {
  expect('crypto.md5("")', 'd41d8cd98f00b204e9800998ecf8427e');
  expect('crypto.md5("abc")', '900150983cd24fb0d6963f7d28e17f72');
  expect('crypto.sha1("abc")', 'a9993e364706816aba3e25717850c26c9cd0d89d');
  expect('crypto.sha256("abc")', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  expect('crypto.sha256("")', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  expect('crypto.md5("The quick brown fox jumps over the lazy dog")', '9e107d9d372bb6826bd81d3542a419d6');
  expect('crypto.sha1("The quick brown fox jumps over the lazy dog")', '2fd4e1c67a2d28fced849ee1bb76e7391b93eb12');
  expect('crypto.sha256("The quick brown fox jumps over the lazy dog")', 'd7a8fbb307d7809469ca9abcb0082e4f8d5651e46d3cdb762d02d0bf37c9e592');
});

test('unicode strings hash as UTF-8', () => {
  expect('crypto.md5("héllo 🌍")', 'a4115cc10566f0181d01df50100b37ff');
  expect('crypto.sha1("héllo 🌍")', '3d100d877e936e4baff8c55a424233d2383c315f');
  expect('crypto.sha256("héllo 🌍")', 'cbbcee01a3fc5f1c0db23e02be25316adf28ede876031fdbabe5f4fabe47ed7f');
  expect('crypto.md5("你好世界")', '65396ee4aad0b4f17aacd1c6112ee364');
  expect('crypto.sha1("你好世界")', 'dabaa5fe7c47fb21be902480a13013f16a1ab6eb');
  expect('crypto.sha256("你好世界")', 'beca6335b20ff57ccc47403ef4d9e0b8fccb4442b3151c2e7d50050673d43172');
  expect('crypto.md5("😀")', '2a02eac39d716a70ecf37579185927b6');
  expect('crypto.sha1("😀")', '9c533688a979a858cbd6a43c9f91aba624651f18');
  expect('crypto.sha256("😀")', 'f0443a342c5ef54783a111b51ba56c938e474c32324d90c3a60c9c8e3a37e2d9');
  expect('crypto.md5("aé😀b")', '05a89f23e0d30f44ccd4e00f7e636ef4');
  expect('crypto.sha1("aé😀b")', '50ca4a8159e507f4d2ec527e61f7eac22179ecba');
  expect('crypto.sha256("aé😀b")', '00dacf6e51ec0cc22bd5b2492710d51a7376eb59f098dc2b60837488aec21f42');
});

test('padding boundaries: 55, 56, 63, 64, 65, 119, 120, 127, 128 and 1000 a\'s', () => {
  const vectors = [
    [55, 'ef1772b6dff9a122358552954ad0df65', 'c1c8bbdc22796e28c0e15163d20899b65621d65a', '9f4390f8d30c2dd92ec9f095b65e2b9ae9b0a925a5258e241c9f1e910f734318'],
    [56, '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699', 'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
    [63, 'b06521f39153d618550606be297466d5', '03f09f5b158a7a8cdad920bddc29b81c18a551f5', '7d3e74a05d7db15bce4ad9ec0658ea98e3f06eeecf16b4c6fff2da457ddc2f34'],
    [64, '014842d480b571495a4a0363793f7367', '0098ba824b5c16427bd7a1122a5a442a25ec644d', 'ffe054fe7ae0cb6dc65c3af9b61d5209f439851db43d0ba5997337df154668eb'],
    [65, 'c743a45e0d2e6a95cb859adae0248435', '11655326c708d70319be2610e8a57d9a5b959d3b', '635361c48bb9eab14198e76ea8ab7f1a41685d6ad62aa9146d301d4f17eb0ae0'],
    [119, '8a7bd0732ed6a28ce75f6dabc90e1613', 'ee971065aaa017e0632a8ca6c77bb3bf8b1dfc56', '31eba51c313a5c08226adf18d4a359cfdfd8d2e816b13f4af952f7ea6584dcfb'],
    [120, '5f61c0ccad4cac44c75ff505e1f1e537', 'f34c1488385346a55709ba056ddd08280dd4c6d6', '2f3d335432c70b580af0e8e1b3674a7c020d683aa5f73aaaedfdc55af904c21c'],
    [127, '020406e1d05cdc2aa287641f7ae2cc39', '89d95fa32ed44a7c610b7ee38517ddf57e0bb975', 'c57e9278af78fa3cab38667bef4ce29d783787a2f731d4e12200270f0c32320a'],
    [128, 'e510683b3f5ffe4093d021808bc6ff70', 'ad5b3fdbcb526778c2839d2f151ea753995e26a0', '6836cf13bac400e9105071cd6af47084dfacad4e5e302c94bfed24e013afb73e'],
    [1000, 'cabe45dcc9ae5b66ba86600cca6b8ba8', '291e9a6c66994949b57ba5e650361e98fc36b1ba', '41edece42d63e8d9bf515a9ba6932e1c20cbc9f5a5d134645adb5db1b9737ea3'],
  ];
  for (const [n, md5, sha1, sha256] of vectors) {
    const s = 'a'.repeat(n);
    expect(`crypto.md5("${s}")`, md5);
    expect(`crypto.sha1("${s}")`, sha1);
    expect(`crypto.sha256("${s}")`, sha256);
  }
});

test('a million a\'s', () => {
  const million = 'a'.repeat(1000000);
  expect(`crypto.md5("${million}")`, '7707d6ae4e027c70eea2a935c2296f21');
  expect(`crypto.sha1("${million}")`, '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  expect(`crypto.sha256("${million}")`, 'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
});

test('a non-string operand is undefined, and strict reports OPA\'s eval_type_error', () => {
  for (const [input, got] of [['1', 'number'], ['null', 'null'], ['[1]', 'array'], ['true', 'boolean'], ['{"a":1}', 'object'], ['1.5', 'number']]) {
    assert.equal(run('crypto.md5(input)', { input }), '[]');
    assert.equal(run('crypto.sha256(input)', { input }), '[]');
    strictError('crypto.md5(input)', input, `crypto.md5: operand 1 must be string but got ${got}`);
    strictError('crypto.sha256(input)', input, `crypto.sha256: operand 1 must be string but got ${got}`);
  }
  strictError('crypto.sha1(input)', '1', 'crypto.sha1: operand 1 must be string but got number');
});

test('arity and ground-literal type errors are compile errors', () => {
  compileError('crypto.md5()', 'crypto.md5: arity mismatch');
  compileError('x := crypto.md5("a", "b")', 'crypto.md5: arity mismatch');
  compileError('crypto.md5(1)', 'crypto.md5: invalid argument(s)');
  compileError('crypto.sha1(null)', 'crypto.sha1: invalid argument(s)');
  assert.equal(run('crypto.md5("a", "b")'), '[]');
});

test('digest(algorithm, bytes) is the raw digest', () => {
  assert.equal(hexOf(digest('md5', utf8Bytes('abc'))), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(hexOf(digest('sha1', utf8Bytes('abc'))), 'a9993e364706816aba3e25717850c26c9cd0d89d');
  assert.equal(hexOf(digest('sha256', utf8Bytes('abc'))), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.deepEqual([...digest('md5', utf8Bytes(''))], [0xd4, 0x1d, 0x8c, 0xd9, 0x8f, 0x00, 0xb2, 0x04, 0xe9, 0x80, 0x09, 0x98, 0xec, 0xf8, 0x42, 0x7e]);
  assert.throws(() => digest('sha512', utf8Bytes('abc')), (err) => err.name === 'InternalError');
});
