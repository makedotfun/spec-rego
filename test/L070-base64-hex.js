// L070-base64-hex: base64/hex builtins (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (expr) => JSON.parse(rego({ modules: [], query: `x := ${expr}` }))[0].bindings.x;

test('encode and decode round-trip, url alphabet and padding', () => {
  assert.equal(value('base64.encode("hello")'), 'aGVsbG8=');
  assert.equal(value('base64.decode("aGVsbG8=")'), 'hello');
  assert.equal(value('base64url.encode("subjects?_d")'), 'c3ViamVjdHM_X2Q=');
  assert.equal(value('base64url.encode_no_pad("hello")'), 'aGVsbG8');
  assert.equal(value('base64url.decode("aGVsbG8")'), 'hello');
  assert.equal(value('base64.is_valid("aGVsbG8=")'), true);
  assert.equal(value('base64.is_valid("abc")'), false);
});

test('hex', () => {
  assert.equal(value('hex.encode("lorem ipsum")'), '6c6f72656d20697073756d');
  assert.equal(value('hex.decode("6C6F")'), 'lo');
});
