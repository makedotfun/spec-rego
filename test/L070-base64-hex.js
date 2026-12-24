// L070-base64-hex: base64, base64url and hex builtins. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, input) => JSON.parse(rego({ query, input })).map((row) => row.bindings?.x);
const call = (expr) => bound(`x := ${expr}`)[0];
const strictError = (expr) => {
  try {
    rego({ query: `x := ${expr}`, strict: true });
  } catch (e) {
    return e;
  }
  return null;
};

test('encode and decode round-trip over UTF-8 bytes', () => {
  assert.equal(call('base64.encode("hello")'), 'aGVsbG8=');
  assert.equal(call('base64.encode("héllo")'), 'aMOpbGxv');
  assert.equal(call('base64.decode("aMOpbGxv")'), 'héllo');
  assert.equal(call('base64url.encode("subjects?_d")'), 'c3ViamVjdHM_X2Q=');
  assert.equal(call('base64url.encode_no_pad("hello")'), 'aGVsbG8');
  assert.equal(call('base64url.decode("aGVsbG8")'), 'hello');
  assert.equal(call('base64url.decode("aGVsbG8=")'), 'hello');
  assert.equal(call('hex.encode("héllo")'), '68c3a96c6c6f');
  assert.equal(call('hex.decode("48656C6C6F")'), 'Hello');
  assert.equal(call('base64.decode("aGVs\\nbG8=")'), 'hello');
});

test('decoded bytes that are not UTF-8 read as U+FFFD, one per byte', () => {
  assert.equal(call('count(hex.decode("fffe"))'), 2);
  assert.equal(call('count(base64.decode("//8="))'), 2);
  assert.equal(call('hex.decode("c3a9")'), 'é');
  assert.equal(call('count(hex.decode("c328"))'), 2);
});

test('is_valid never errors', () => {
  assert.equal(call('base64.is_valid("")'), true);
  assert.equal(call('base64.is_valid("aGVsbG8=")'), true);
  assert.equal(call('base64.is_valid("aGVsbG8")'), false);
  assert.equal(call('base64.is_valid("abc")'), false);
  assert.deepEqual(bound('x := base64.is_valid(input)', '1'), [false]);
});

test('refusals are undefined, and Go errors when strict', () => {
  assert.deepEqual(bound('x := base64.decode("aGVsbG8")'), []);
  const cases = [
    ['base64.decode("aGVsbG8")', 'base64.decode: illegal base64 data at input byte 4'],
    ['base64.decode("abc")', 'base64.decode: illegal base64 data at input byte 0'],
    ['base64.decode("YQ=")', 'base64.decode: illegal base64 data at input byte 3'],
    ['base64.decode("YQ==YQ==")', 'base64.decode: illegal base64 data at input byte 4'],
    ['base64url.decode("a")', 'base64url.decode: illegal base64url string: a'],
    ['hex.decode("fghijkl")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'"],
    ['hex.decode("abc")', 'hex.decode: encoding/hex: odd length hex string'],
    ['hex.decode("abg")', "hex.decode: encoding/hex: invalid byte: U+0067 'g'"],
    ['hex.decode("\'\'")', "hex.decode: encoding/hex: invalid byte: U+0027 '''"],
    ['hex.decode("\\\\\\\\")', "hex.decode: encoding/hex: invalid byte: U+005C '\\'"],
  ];
  for (const [expr, message] of cases) {
    const e = strictError(expr);
    assert.equal(e?.code, 'eval_builtin_error', expr);
    assert.equal(e?.message, message, expr);
  }
});
