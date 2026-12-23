import assert from 'node:assert/strict';
import test from 'node:test';
import { digest } from '../src/builtins/hashes.js';
import { hexOf, utf8 } from '../src/builtins/hashes/common.js';
import { rego } from '../src/index.js';

const vectors = [
  ['', 'd41d8cd98f00b204e9800998ecf8427e', 'da39a3ee5e6b4b0d3255bfef95601890afd80709',
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'],
  ['abc', '900150983cd24fb0d6963f7d28e17f72', 'a9993e364706816aba3e25717850c26c9cd0d89d',
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'],
  ['a'.repeat(56), '3b0c8ac703f828b04c6c197006d17218', 'c2db330f6083854c99d4b5bfb6e8f29f201be699',
    'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a'],
  ['héllo 🌍', 'a4115cc10566f0181d01df50100b37ff', '3d100d877e936e4baff8c55a424233d2383c315f',
    'cbbcee01a3fc5f1c0db23e02be25316adf28ede876031fdbabe5f4fabe47ed7f'],
];

test('digest vectors', () => {
  for (const [s, md5, sha1, sha256] of vectors) {
    assert.equal(hexOf(digest('md5', utf8(s))), md5);
    assert.equal(hexOf(digest('sha1', utf8(s))), sha1);
    assert.equal(hexOf(digest('sha256', utf8(s))), sha256);
  }
});

test('builtins through rego()', () => {
  const out = rego({ modules: [], query: 'x := crypto.sha256("abc")' });
  assert.match(out, /ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad/);
});
