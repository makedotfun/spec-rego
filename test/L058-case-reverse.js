import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function call(name, value, strict = false) {
  const input = JSON.stringify({ value });
  const query = `${name}(input.value)`;
  return JSON.parse(rego({ query, input, strict })).map(row => row.expressions[0].value);
}

test('one input code point maps to one output, without word or locale context', () => {
  assert.deepEqual(call('lower', 'ΟΣ ΣΣ İIıi ẞ'), ['οσ σσ iiıi ß']);
  assert.deepEqual(call('upper', 'straße ﬃ ςσ İIıi'), ['STRAßE ﬃ ΣΣ İIII']);
  assert.deepEqual(call('upper', 'e\u0301 ΐ ǰ'), ['E\u0301 ΐ ǰ']);
});

test('Greek compound vowels keep their subscript in the simple capital', () => {
  const small = '\u1f80\u1f97\u1fa2\u1fb3\u1fc3\u1ff3';
  const capital = '\u1f88\u1f9f\u1faa\u1fbc\u1fcc\u1ffc';
  assert.deepEqual(call('upper', small + capital), [capital + capital]);
  assert.deepEqual(call('lower', capital), [small]);
});

test('Unicode case pairs include recent Latin and supplementary letters', () => {
  const capital = '\ua7cb\ua7ce\ua7d2\ua7d4\u{10d65}\u{16ea0}\u{16eb8}';
  const small = '\u0264\ua7cf\ua7d3\ua7d5\u{10d85}\u{16ebb}\u{16ed3}';
  assert.deepEqual(call('lower', capital), [small]);
  assert.deepEqual(call('upper', small), [capital]);
});

test('reverse preserves surrogate pairs but reverses combining marks independently', () => {
  assert.deepEqual(call('strings.reverse', '𝄞e\u0301🐋'), ['🐋\u0301e𝄞']);
});

test('empty strings are defined and dynamic type errors honor strict mode', () => {
  for (const name of ['lower', 'upper', 'strings.reverse']) {
    assert.deepEqual(call(name, ''), ['']);
    assert.deepEqual(call(name, []), []);
    assert.throws(() => call(name, [], true), {
      code: 'eval_type_error', message: `${name}: operand 1 must be string but got array`,
    });
  }
});
