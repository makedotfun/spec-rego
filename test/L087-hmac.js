// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512, crypto.hmac.equal (DESIGN.md
// "Leaves"). Expected outcomes are OPA v1.23.0's, Go's crypto/hmac underneath; the
// byte-level vectors are RFC 2202's (HMAC-MD5, HMAC-SHA-1) and RFC 4231's (HMAC-SHA-256,
// HMAC-SHA-384, HMAC-SHA-512).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { hmac } from '../src/builtins/hmac.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const is = (expr, expected, input) => assert.equal(value(expr, input), expected, expr);
const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
const filled = (byte, length) => new Uint8Array(length).fill(byte);
const ascii = (text) => Uint8Array.from([...text].map((ch) => ch.charCodeAt(0)));

test('the examples: message first, key second', () => {
  is('crypto.hmac.md5("foo", "bar")', '31b6db9e5eb4addb42f1a6ca07367adc');
  is('crypto.hmac.sha1("foo", "bar")', '85d155c55ed286a300bd1cf124de08d87e914f3a');
  is('crypto.hmac.sha256("foo", "bar")',
    '147933218aaabc0b8b10a2b3a5c34684c8d94341bcf10a4736dc7270f7741851');
  is('crypto.hmac.sha512("foo", "bar")',
    '24257d7210582a65c731ec55159c8184cc24c02489453e58587f71f44c23a2d6'
      + '1b4b72154a89d17b2d49448a8452ea066f4fc56a2bcead45c088572ffccdb3d8');
});

test('the operands are hashed as their UTF-8 bytes', () => {
  is('crypto.hmac.md5("åäöçß🥲♙Ω", "秘密の")', '20a8743c2157ac60b7e8b79c83651b8d');
  is('crypto.hmac.sha1("åäöçß🥲♙Ω", "秘密の")',
    '81759c39013935fcf0de833d44c8018d7c1455dd');
  is('crypto.hmac.sha256("åäöçß🥲♙Ω", "秘密の")',
    'eb90daeb76d4b2571fbdaf94bbb240809faa8fed93ec0c260dd38c3fdf8d963a');
  is('crypto.hmac.sha512("åäöçß🥲♙Ω", "秘密の")',
    '192f5afded233d6e21427aa26ed267ac118cfa2971013d91cbed530c0b208d78'
      + '138b83dfe1d6cc3553d7bd518f22a481402c723028e1279d1ffbe8f11ea6b125');
});

test('empty message and empty key', () => {
  is('crypto.hmac.md5("", "")', '74e6f7298a9c2d168935f58c001bad88');
  is('crypto.hmac.sha256("", "key")',
    '5d5d139563c95b5967b9bd9a8c9b233a9dedb45072794cd232dc1b74832607d0');
  is('crypto.hmac.sha512("message", "")',
    '08fce52f6395d59c2a3fb8abb281d74ad6f112b9a9c787bcea290d94dadbc82b'
      + '2ca3e5e12bf2277c7fedbb0154d5493e41bb7459f63c8e39554ea3651b812492');
});

test('a key longer than the block is hashed first', () => {
  const message = 'm'.repeat(200);
  const key = 'k'.repeat(200);
  is(`crypto.hmac.md5("${message}", "${key}")`, '4650d21c5010a4dc6d28e56676c0f2f9');
  is(`crypto.hmac.sha1("${message}", "${key}")`, 'e17d00d85cc78942ab63e97d376442e76cf58bf6');
  is(`crypto.hmac.sha256("${message}", "${key}")`,
    'b01acc65b25b13c77cdfdb326f6c829015486f31ab6751321466a2b5e8f76cae');
  is(`crypto.hmac.sha512("${message}", "${key}")`,
    '7079f5183f1f4e8d78fcaf353dd7e6510da666dde31c8d58a9d9a4890a2a898e'
      + '9c39207e5757ed13fa4bc105b0e441e2725eac242ed4d0d1bbb1b36f94a649c3');
});

test('crypto.hmac.equal compares the whole strings', () => {
  is('crypto.hmac.equal("31b6db9e5eb4addb42f1a6ca07367adc",'
    + ' "31b6db9e5eb4addb42f1a6ca07367adc")', true);
  is('crypto.hmac.equal("31b6db9e5eb4addb42f1a6ca07367adc", "31b6db9e5eb4addb")', false);
  is('crypto.hmac.equal("abc", "abd")', false);
  is('crypto.hmac.equal("", "")', true);
  is('crypto.hmac.equal("", "a")', false);
});

test('a non-string operand is OPA\'s type error, by position', () => {
  for (const name of ['crypto.hmac.md5', 'crypto.hmac.sha1', 'crypto.hmac.sha256',
    'crypto.hmac.sha512', 'crypto.hmac.equal']) {
    assert.throws(() => rego({ query: `x := ${name}(input, "k")`, input: '1', strict: true }),
      (err) => {
        assert.equal(err.message, `${name}: operand 1 must be string but got number`);
        return true;
      });
    assert.throws(() => rego({ query: `x := ${name}("m", input)`, input: 'true', strict: true }),
      (err) => {
        assert.equal(err.message, `${name}: operand 2 must be string but got boolean`);
        return true;
      });
  }
});

test('hmac over bytes: the RFC vectors, sha384 included for L089-jwt-hs', () => {
  const cases = [
    // [key, message, {algorithm: hex}] — RFC 2202 / RFC 4231 cases 1, 2 and 6 (the last a
    // key longer than every block size).
    [filled(0x0b, 20), ascii('Hi There'), {
      md5: '5ccec34ea9656392457fa1ac27f08fbc',
      sha1: 'b617318655057264e28bc0b6fb378c8ef146be00',
      sha256: 'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7',
      sha384: 'afd03944d84895626b0825f4ab46907f15f9dadbe4101ec6'
        + '82aa034c7cebc59cfaea9ea9076ede7f4af152e8b2fa9cb6',
      sha512: '87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cde'
        + 'daa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854',
    }],
    [ascii('Jefe'), ascii('what do ya want for nothing?'), {
      md5: '750c783e6ab0b503eaa86e310a5db738',
      sha1: 'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
      sha256: '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
      sha384: 'af45d2e376484031617f78d2b58a6b1b9c7ef464f5a01b47'
        + 'e42ec3736322445e8e2240ca5e69e2c78b3239ecfab21649',
      sha512: '164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea250554'
        + '9758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737',
    }],
    [filled(0xaa, 131), ascii('Test Using Larger Than Block-Size Key - Hash Key First'), {
      md5: 'bfecaf4efff90a3a668f3922fec3762d',
      sha1: '90d0dace1c1bdc957339307803160335bde6df2b',
      sha256: '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54',
      sha384: '4ece084485813e9088d2c63a041bc5b44f9ef1012a2b588f'
        + '3cd11f05033ac4c60c2ef6ab4030fe8296248df163f44952',
      sha512: '80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f352'
        + '6b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598',
    }],
  ];
  for (const [key, message, expected] of cases) {
    for (const [algorithm, want] of Object.entries(expected)) {
      assert.equal(hex(hmac(algorithm, key, message)), want, algorithm);
    }
  }
});
