// L086-hashes: crypto.md5, crypto.sha1, crypto.sha256 (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, Go's crypto/md5, crypto/sha1 and crypto/sha256
// underneath; the long-message vectors are the specifications' own.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { digest } from '../src/builtins/hashes.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const is = (expr, expected, input) => assert.equal(value(expr, input), expected, expr);
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

test('the examples', () => {
  is('crypto.md5("lorem ipsum")', '80a751fde577028640c419000e33eba6');
  is('crypto.sha1("lorem ipsum")', 'bfb7759a67daeb65410490b4d98bb9da7d1ea2ce');
  is('crypto.sha256("lorem ipsum")',
    '5e2bf57d3f40c4b6df69daf1936cb766f832374b4fc0259a7cbff06e2f70f269');
});

test('empty and short messages', () => {
  is('crypto.md5("")', 'd41d8cd98f00b204e9800998ecf8427e');
  is('crypto.sha1("")', 'da39a3ee5e6b4b0d3255bfef95601890afd80709');
  is('crypto.sha256("")', 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  is('crypto.md5("abc")', '900150983cd24fb0d6963f7d28e17f72');
  is('crypto.sha1("abc")', 'a9993e364706816aba3e25717850c26c9cd0d89d');
  is('crypto.sha256("abc")', 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
});

test('the operand is hashed as its UTF-8 bytes', () => {
  is('crypto.sha256("沈阳")', '85888112127c390d39392fe9eb41bb798041a4fe41ac42b4faedb4bd8d2db0e3');
  is('crypto.sha256("☃")', '51643361c79ecaef25a8de802de24f570ba25d9c2df1d22d94fade11b4f466cc');
  is('crypto.sha256("𝄞")', 'e419efd3d6046adf7662b0daadab65047e8014a523316d7ccc8710de694aa9b6');
});

test('a non-string operand is OPA\'s type error', () => {
  for (const name of ['crypto.md5', 'crypto.sha1', 'crypto.sha256']) {
    assert.throws(() => rego({ query: `x := ${name}(input)`, input: '1', strict: true }),
      (err) => {
        assert.equal(err.message, `${name}: operand 1 must be string but got number`);
        return true;
      });
  }
});

test('digest over bytes, across block and padding boundaries', () => {
  const million = new Uint8Array(1000000).fill(0x61);
  assert.equal(hex(digest('md5', million)), '7707d6ae4e027c70eea2a935c2296f21');
  assert.equal(hex(digest('sha1', million)), '34aa973cd4c4daa4f61eeb2bdbad27316534016f');
  assert.equal(hex(digest('sha256', million)),
    'cdc76e5c9914fb9281a1c7e284d73e67f1809a48a497200e046d39ccc7112cd0');
  // 56 bytes is the first length whose padding spills into a second block.
  const fiftySix = new Uint8Array(56).fill(0x61);
  assert.equal(hex(digest('sha256', fiftySix)),
    'b35439a4ac6f0948b6d6f9e3c6af0f5f590ce20f1bde7090ef7970686ec6738a');
});
