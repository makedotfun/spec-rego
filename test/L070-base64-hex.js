// L070-base64-hex: base64.*, base64url.*, hex.* (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { base64UrlDecode } from '../src/builtins/base64-hex.js';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('encode/decode round trips, alphabets and padding', () => {
  assert.deepEqual(
    bound('x := [base64.encode("hello"), base64.decode("aGVsbG8="), base64url.encode("subjects?_d"), base64url.encode_no_pad("hello"), base64url.decode("aGVsbG8"), base64url.decode("aGVsbG8="), hex.encode("lorem ipsum"), hex.decode("6C6F72656D")]'),
    [['aGVsbG8=', 'hello', 'c3ViamVjdHM_X2Q=', 'aGVsbG8', 'hello', 'hello', '6c6f72656d20697073756d', 'lorem']],
  );
});

test('UTF-8 bytes in strings, invalid bytes become U+FFFD', () => {
  assert.deepEqual(bound('x := [base64.encode("é"), base64.decode("w6k="), hex.decode("fffe")]'),
    [['w6k=', 'é', '��']]);
});

test('is_valid and decode failures', () => {
  assert.deepEqual(
    bound('x := [base64.is_valid("aGVsbG8="), base64.is_valid("abc"), base64.is_valid("{not}"), base64.is_valid("")]'),
    [[true, false, false, true]],
  );
  assert.deepEqual(bound('x := base64.decode("aGVsbG8")'), []);
  assert.throws(
    () => rego({ query: 'x := hex.decode("6g")', strict: true }),
    /invalid byte: U\+0067 'g'/,
  );
  assert.throws(
    () => rego({ query: 'x := hex.decode("6c6")', strict: true }),
    /odd length hex string/,
  );
});

test('base64UrlDecode export: padded or not, null on failure', () => {
  assert.deepEqual([...base64UrlDecode('aGVsbG8=')], [104, 101, 108, 108, 111]);
  assert.deepEqual([...base64UrlDecode('aGVsbG8')], [104, 101, 108, 108, 111]);
  assert.equal(base64UrlDecode('a'), null);
  assert.equal(base64UrlDecode('aGVsbG8*'), null);
});
