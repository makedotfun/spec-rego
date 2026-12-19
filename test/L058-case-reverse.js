import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';

const call = (name, x) => builtinOf(name).fn([x]);

test('lower does not use contextual final sigma or additional combining dots', () => {
  assert.equal(call('lower', 'İIǅΟΣẞ'), 'iiǆοσß');
  assert.equal(call('lower', 'Σςσ'), 'σςσ');
});

test('full upper-case expansions stay single runes', () => {
  assert.equal(call('upper', 'aßœﬃᾶẖıς'), 'AßŒﬃᾶẖIΣ');
  assert.equal(call('upper', 'ᾳᾆᾲᾠᾼ'), 'ᾼᾎᾲᾨᾼ');
  assert.equal(call('upper', 'ᾳῃῳ'), 'ᾼῌῼ');
});

test('Unicode 17 pairs work with both Unicode 16 and 17 runtimes', () => {
  const capitals = '\ua7ce\ua7d2\ua7d4\u{16ea0}\u{16eb8}';
  const small = '\ua7cf\ua7d3\ua7d5\u{16ebb}\u{16ed3}';
  assert.equal(call('upper', small), capitals);
  assert.equal(call('lower', capitals), small);
  const gap = '\u{16eb9}\u{16eba}';
  assert.equal(call('upper', gap), gap);
  assert.equal(call('lower', gap), gap);
});

test('non-BMP characters survive mapping', () => {
  assert.equal(call('upper', '𐐨🐾'), '𐐀🐾');
  assert.equal(call('lower', '𐐀🐾'), '𐐨🐾');
});

test('reverse acts on individual runes, including combining marks', () => {
  const s = '☕e\u0301🍵';
  assert.equal(call('strings.reverse', s), '🍵\u0301e☕');
  const query = 'x = strings.reverse(strings.reverse(input))';
  assert.equal(JSON.parse(rego({ query, input: JSON.stringify(s) }))[0].bindings.x, s);
});

test('empty strings, spaces and punctuation', () => {
  for (const name of ['upper', 'lower', 'strings.reverse']) {
    assert.equal(call(name, ''), '');
    assert.equal(call(name, ' ! '), ' ! ');
    assert.throws(() => call(name, null), { code: 'eval_type_error', message: name + ': operand 1 must be string but got null' });
  }
});
