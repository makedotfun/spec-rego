// L058-case-reverse: lower, upper (Go's per-rune case maps), strings.reverse.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const evalX = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))[0].bindings.x;

test('lower and upper apply Go per-rune Unicode case mapping', () => {
  assert.equal(evalX('x := lower("AbCdEf")'), 'abcdef');
  assert.equal(evalX('x := upper("AbCdEf")'), 'ABCDEF');
  assert.equal(evalX('x := lower("ΟΣ")'), 'οσ');
  assert.equal(evalX('x := lower("\u0130")'), 'i');
  assert.equal(evalX('x := upper("ß")'), 'ß');
  assert.equal(evalX('x := upper("привет")'), 'ПРИВЕТ');
});

test('strings.reverse reverses Unicode code points and checks operand type', () => {
  assert.equal(evalX('x := strings.reverse("bar")'), 'rab');
  assert.equal(evalX('x := strings.reverse("")'), '');
  assert.equal(evalX('x := strings.reverse("1😀𝛾")'), '𝛾😀1');
  assert.throws(
    () => rego({ query: 'x := strings.reverse(input.v)', input: '{"v":123}', strict: true }),
    (err) => err.code === 'eval_type_error' && err.message === 'strings.reverse: operand 1 must be string but got number',
  );
});
