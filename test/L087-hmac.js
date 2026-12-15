// L087-hmac: crypto.hmac.md5, .sha1, .sha256, .sha512 and crypto.hmac.equal (DESIGN.md
// "Leaves"). Expected MACs are the RFC 2202 (MD5, SHA-1) and RFC 4231 (SHA-256, SHA-384,
// SHA-512) test vectors and the standard values for empty and boundary-length inputs, as
// OPA v1.23.0 answers them: (message, key), UTF-8 bytes, lowercase hex.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hmac } from '../src/builtins/hmac.js';
import { rego } from '../src/index.js';

const bound = (query, extra = {}) => JSON.parse(rego({ query, ...extra })).map((row) => row.bindings?.x);
const hexOf = (bytes) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
const encode = (text) => new TextEncoder().encode(text);
const filled = (length, byte) => new Uint8Array(length).fill(byte);

// [message, key, md5, sha1, sha256, sha512] through rego().
const TEXT_VECTORS = [
  ['foo', 'bar', '31b6db9e5eb4addb42f1a6ca07367adc', '85d155c55ed286a300bd1cf124de08d87e914f3a',
    '147933218aaabc0b8b10a2b3a5c34684c8d94341bcf10a4736dc7270f7741851',
    '24257d7210582a65c731ec55159c8184cc24c02489453e58587f71f44c23a2d61b4b72154a89d17b2d49448a8452ea066f4fc56a2bcead45c088572ffccdb3d8'],
  ['åäöçß🥲♙Ω', '秘密の', '20a8743c2157ac60b7e8b79c83651b8d', '81759c39013935fcf0de833d44c8018d7c1455dd',
    'eb90daeb76d4b2571fbdaf94bbb240809faa8fed93ec0c260dd38c3fdf8d963a',
    '192f5afded233d6e21427aa26ed267ac118cfa2971013d91cbed530c0b208d78138b83dfe1d6cc3553d7bd518f22a481402c723028e1279d1ffbe8f11ea6b125'],
  ['', '', '74e6f7298a9c2d168935f58c001bad88', 'fbdb1d1b18aa6c08324b7d64b71fb76370690e1d',
    'b613679a0814d9ec772f95d778c35fc5ff1697c493715653c6c712144292c5ad',
    'b936cee86c9f87aa5d3c6f2e84cb5a4239a5fe50480a6ec66b70ab5b1f4ac6730c6c515421b327ec1d69402e53dfb49ad7381eb067b338fd7b0cb22247225d47'],
  ['foo', '', '4acb10ca3965a14a080297db0921950c', 'a3cc770fc033e2cb419d42b64e0081a3bd3be30e',
    '0c0d98f7e3d9d45e72e8877bc1b104327efb9c07b18f2ffeced76d81307f1fff',
    '7f3fd3fd7172d3d951a7c71ebe61bf59aeb486a4a9ce635cdc7aec32cf4a25b4e1324b92c0ee4d79d1248c70ca1f30a36c73ee2a61cba303b5a907d28b38b01f'],
  ['', 'bar', 'e14d46e1523d95e93eadcabd2bfbf075', '78f444a9b7282e9e1ae0f520044e8d9b52243ec9',
    'fdd896188b420069e37d276f977db483eef7be1e5eea050a7b3cf4e9708f143d',
    '90dc0e675efbf3e362c922d6074b725346106073971c9e6a1089aec4d79765de121985a1d8aa27c6129061adedb2583d07555fcb7e28ba7b29732c9f6dd2edd2'],
  // RFC 2202/4231 case 2.
  ['what do ya want for nothing?', 'Jefe', '750c783e6ab0b503eaa86e310a5db738',
    'effcdf6ae5eb2fa2d27416d5f184df9c259a7c79',
    '5bdcc146bf60754e6a042426089575c75a003f089d2739839dec58b964ec3843',
    '164b7a7bfcf819e2e395fbe73b56e0a387bd64222e831fd610270cd7ea2505549758bf75c05a994a6d034f65f8f0e6fdcaeab1a34d4a6b4b636e070a38bce737'],
];

test('the four builtins over known strings, through rego()', () => {
  const names = ['crypto.hmac.md5', 'crypto.hmac.sha1', 'crypto.hmac.sha256', 'crypto.hmac.sha512'];
  for (const [message, key, ...expected] of TEXT_VECTORS) {
    const input = JSON.stringify({ message, key });
    names.forEach((name, i) => {
      assert.deepEqual(bound(`x := ${name}(input.message, input.key)`, { input }), [expected[i]],
        `${name} ${JSON.stringify(message)}`);
    });
  }
  // The output-argument form binds the MAC.
  assert.deepEqual(bound('crypto.hmac.sha256("foo", "bar", x)'),
    ['147933218aaabc0b8b10a2b3a5c34684c8d94341bcf10a4736dc7270f7741851']);
});

test('hmac() over the RFC byte vectors, sha384 included', () => {
  // Case 1: key of 0x0b (16 bytes for MD5, 20 for the SHAs), data "Hi There".
  assert.equal(hexOf(hmac('md5', filled(16, 0x0b), encode('Hi There'))),
    '9294727a3638bb1c13f48ef8158bfc9d');
  assert.equal(hexOf(hmac('sha1', filled(20, 0x0b), encode('Hi There'))),
    'b617318655057264e28bc0b6fb378c8ef146be00');
  assert.equal(hexOf(hmac('sha256', filled(20, 0x0b), encode('Hi There'))),
    'b0344c61d8db38535ca8afceaf0bf12b881dc200c9833da726e9376c2e32cff7');
  assert.equal(hexOf(hmac('sha384', filled(20, 0x0b), encode('Hi There'))),
    'afd03944d84895626b0825f4ab46907f15f9dadbe4101ec682aa034c7cebc59cfaea9ea9076ede7f4af152e8b2fa9cb6');
  assert.equal(hexOf(hmac('sha512', filled(20, 0x0b), encode('Hi There'))),
    '87aa7cdea5ef619d4ff0b4241a1d6cb02379f4e2ce4ec2787ad0b30545e17cdedaa833b7d6b8a702038b274eaea3f4e4be9d914eeb61f1702e696c203a126854');
  // Case 3: key of 0xaa, data of 50 bytes of 0xdd.
  assert.equal(hexOf(hmac('md5', filled(16, 0xaa), filled(50, 0xdd))),
    '56be34521d144c88dbb8c733f0e8b3f6');
  assert.equal(hexOf(hmac('sha1', filled(20, 0xaa), filled(50, 0xdd))),
    '125d7342b9ac11cd91a39af48aa17b4f63f175d3');
  assert.equal(hexOf(hmac('sha256', filled(20, 0xaa), filled(50, 0xdd))),
    '773ea91e36800e46854db8ebd09181a72959098b3ef8c122d9635514ced565fe');
  assert.equal(hexOf(hmac('sha512', filled(20, 0xaa), filled(50, 0xdd))),
    'fa73b0089d56a284efb0f0756c890be9b1b5dbdd8ee81a3655f83e33b2279d39bf3e848279a722c806b485a47e67c807b946a337bee8942674278859e13292fb');
});

test('a key longer than the block is hashed first', () => {
  const first = encode('Test Using Larger Than Block-Size Key - Hash Key First');
  // RFC 2202 case 6: 80 bytes of 0xaa, over the 64-byte block of MD5 and SHA-1.
  assert.equal(hexOf(hmac('md5', filled(80, 0xaa), first)), '6b1ab7fe4bd7bf8f0b62e6ce61b9d0cd');
  assert.equal(hexOf(hmac('sha1', filled(80, 0xaa), first)),
    'aa4ae5e15272d00e95705637ce8a3b55ed402112');
  const larger = encode('Test Using Larger Than Block-Size Key and Larger Than One Block-Size Data');
  assert.equal(hexOf(hmac('md5', filled(80, 0xaa), larger)), '6f630fad67cda0ee1fb1f562db3aa53e');
  assert.equal(hexOf(hmac('sha1', filled(80, 0xaa), larger)),
    'e8e99d0f45237d786d6bbaa7965c7808bbff1a91');
  // RFC 4231 cases 6 and 7: 131 bytes of 0xaa, over the 128-byte block of SHA-384/SHA-512
  // (and the 64-byte block of SHA-256).
  assert.equal(hexOf(hmac('sha256', filled(131, 0xaa), first)),
    '60e431591ee0b67f0d8a26aacbf5b77f8e0bc6213728c5140546040f0ee37f54');
  assert.equal(hexOf(hmac('sha384', filled(131, 0xaa), first)),
    '4ece084485813e9088d2c63a041bc5b44f9ef1012a2b588f3cd11f05033ac4c60c2ef6ab4030fe8296248df163f44952');
  assert.equal(hexOf(hmac('sha512', filled(131, 0xaa), first)),
    '80b24263c7c1a3ebb71493c1dd7be8b49b46d1f41b4aeec1121b013783f8f3526b56d037e05f2598bd0fd2215d6a1e5295e64f73f63f0aec8b915a985d786598');
  const longest = encode('This is a test using a larger than block-size key and a larger than '
    + 'block-size data. The key needs to be hashed before being used by the HMAC algorithm.');
  assert.equal(hexOf(hmac('sha256', filled(131, 0xaa), longest)),
    '9b09ffa71b942fcb27635fbcd5b0e944bfdc63644f0713938a7f51535c3a35e2');
  assert.equal(hexOf(hmac('sha512', filled(131, 0xaa), longest)),
    'e37b6a775dc87dbaa4dfa9f96e5e3ffddebd71f8867289865df5a32d20cdc944b6022cac3c4982b10d5eeb55c3e4de15134676fb6de0446065c97440fa8c6a58');
  // Either side of each block size, as strings through rego().
  assert.deepEqual(bound('x := crypto.hmac.sha256("m", input)', { input: JSON.stringify('k'.repeat(64)) }),
    ['3b7a8d453e76edb519238a515105a57508d0f169f480ebeee120a9e7803289fa']);
  assert.deepEqual(bound('x := crypto.hmac.sha256("m", input)', { input: JSON.stringify('k'.repeat(65)) }),
    ['c2d7d4c2256ddb097409ec0c67e1d58fa1a007fc6932cac0d892a525d08af7cc']);
  assert.deepEqual(bound('x := crypto.hmac.sha512("m", input)', { input: JSON.stringify('k'.repeat(128)) }),
    ['9592ecd80ce4ede3e27656eda4ba50730bb9f3220571039ccd3970f290c3aed45ae9ec0522d64471f8628a1a57e686d758a1881724e54a67a9f8868d425caa02']);
  assert.deepEqual(bound('x := crypto.hmac.sha512("m", input)', { input: JSON.stringify('k'.repeat(129)) }),
    ['1a960aeb80731a01e1b88da7d4379138aed9e5778f86ca8d9b1fce9d1f5dea33ac12e8ff60126388cbbd55eae65f426e0aa2a3bbda1a5fc589f61c00a21fbc98']);
});

test('message lengths either side of the padding boundaries', () => {
  // [length of 'a' repeated, sha256 with key "key", sha512 with key "key"]
  for (const [length, sha256, sha512] of [
    [55, '5c753ac4cf15a28e7b5a045ba8ce75e02545a313f326021d770912f768fb53ef',
      '15119dd52a183cecc0128cb9d91157a6b1ec1b51adfaddfa1f005abf0c45ae76867a5a4c7cb215bae3490e078b843d4f5963eec63583172e966e8c495de7665b'],
    [56, 'e9613a403652aa5873dba8b56f223826236e87559a8d8ac63190613796d2319a',
      '3807ffc450dc0a9f4c9070bcf472672469fb32b619fb6d750de122305b8227590693ad095bd3c6e8cdbd8db0a186e703fe95252f4e51c9b59c08fc474407af51'],
    [120, 'd1cd515a6389be4c26cf09c03af5b128fe8fcc95992b8e2bae38bef7e54b3ef1',
      'f5d5eb64df6c20883d59259bbdfbe22c7f3b98ea6fd382e95843c085c0a0508d2df26183383c5f603cd1640d9b288bc3ed9aa4b9e94fef36aca3b01363165393'],
    [1000, 'db636adca1d68c3ad2b38a24933870131c45f55262bf8f07b0c9bdc728ee5fb9',
      '7bd96c6e93049525a09ca63af37f7011a2b7f5b5dc3a01445ac4681de46e36ba7d338f7b62dda3c64562257b07510f7357a799040afa9ab3d83a03e0fd329736'],
  ]) {
    const message = encode('a'.repeat(length));
    assert.equal(hexOf(hmac('sha256', encode('key'), message)), sha256, `sha256 ${length}`);
    assert.equal(hexOf(hmac('sha512', encode('key'), message)), sha512, `sha512 ${length}`);
  }
  const key = filled(200, 0x5a);
  const message = filled(300, 0xa5);
  const keyCopy = Uint8Array.from(key);
  const messageCopy = Uint8Array.from(message);
  assert.equal(hmac('md5', key, message).length, 16);
  assert.equal(hmac('sha1', key, message).length, 20);
  assert.equal(hmac('sha256', key, message).length, 32);
  assert.equal(hmac('sha384', key, message).length, 48);
  assert.equal(hmac('sha512', key, message).length, 64);
  assert.deepEqual(key, keyCopy);
  assert.deepEqual(message, messageCopy);
  assert.throws(() => hmac('sha224', key, message), /unknown algorithm sha224/);
});

test('a lone surrogate escape reads as U+FFFD in message and key alike', () => {
  assert.deepEqual(bound('x := crypto.hmac.sha256("\\ud800", "\\udfff")'),
    ['e8697ed699b1b968b150db207180209bed38528053fa17b193fbf87223351e94']);
});

test('crypto.hmac.equal over decoded bytes: case, length and emptiness', () => {
  const equal = (a, b) => bound('x := crypto.hmac.equal(input.a, input.b)',
    { input: JSON.stringify({ a, b }) });
  assert.deepEqual(equal('31b6db9e5eb4addb42f1a6ca07367adc', '31b6db9e5eb4addb42f1a6ca07367adc'), [true]);
  assert.deepEqual(equal('31B6DB9E5EB4ADDB42F1A6CA07367ADC', '31b6db9e5eb4addb42f1a6ca07367adc'), [true]);
  assert.deepEqual(equal('AbCd', 'aBcD'), [true]);
  assert.deepEqual(equal('', ''), [true]);
  assert.deepEqual(equal('00', '01'), [false]);
  assert.deepEqual(equal('31b6db9e5eb4addb42f1a6ca07367adc', '31b6db9e5eb4addb'), [false]);
  assert.deepEqual(equal('', '00'), [false]);
  assert.deepEqual(equal('aabb', 'aabbcc'), [false]);
});

test('crypto.hmac.equal with bad hex is an eval_builtin_error, strict and not', () => {
  for (const [a, b, message] of [
    ['zz', '00', "crypto.hmac.equal: encoding/hex: invalid byte: U+007A 'z'"],
    ['00', '0g', "crypto.hmac.equal: encoding/hex: invalid byte: U+0067 'g'"],
    ['g', '00', "crypto.hmac.equal: encoding/hex: invalid byte: U+0067 'g'"],
    ['00g', '0000', "crypto.hmac.equal: encoding/hex: invalid byte: U+0067 'g'"],
    ['abc', 'aabb', 'crypto.hmac.equal: encoding/hex: odd length hex string'],
    ['aabb', 'abc', 'crypto.hmac.equal: encoding/hex: odd length hex string'],
    ['éé', 'aabb', "crypto.hmac.equal: encoding/hex: invalid byte: U+00C3 'Ã'"],
    ['\u0001\u0002', 'aabb', 'crypto.hmac.equal: encoding/hex: invalid byte: U+0001'],
    ["'0", 'aabb', "crypto.hmac.equal: encoding/hex: invalid byte: U+0027 '\\''"],
    ['\\0', 'aabb', "crypto.hmac.equal: encoding/hex: invalid byte: U+005C '\\\\'"],
  ]) {
    const input = JSON.stringify({ a, b });
    const query = 'x := crypto.hmac.equal(input.a, input.b)';
    assert.throws(() => rego({ query, input, strict: true }),
      (err) => err.name === 'RegoError' && err.code === 'eval_builtin_error' && err.message === message,
      `${JSON.stringify(a)} ${JSON.stringify(b)}`);
    assert.equal(rego({ query, input }), '[]');
  }
});

test('a non-string operand is an eval_type_error, strict and not', () => {
  for (const [query, input, message] of [
    ['x := crypto.hmac.md5(input, "k")', '1', 'crypto.hmac.md5: operand 1 must be string but got number'],
    ['x := crypto.hmac.sha1("m", input)', 'true', 'crypto.hmac.sha1: operand 2 must be string but got boolean'],
    ['x := crypto.hmac.sha256(input, "k")', 'null', 'crypto.hmac.sha256: operand 1 must be string but got null'],
    ['x := crypto.hmac.sha512("m", input)', '[1]', 'crypto.hmac.sha512: operand 2 must be string but got array'],
    ['x := crypto.hmac.equal(input, "00")', '{"a": 1}',
      'crypto.hmac.equal: operand 1 must be string but got object'],
    ['x := crypto.hmac.equal("00", input)', '1', 'crypto.hmac.equal: operand 2 must be string but got number'],
  ]) {
    assert.throws(() => rego({ query, input, strict: true }),
      (err) => err.name === 'RegoError' && err.code === 'eval_type_error' && err.message === message);
    assert.equal(rego({ query, input }), '[]');
  }
});
