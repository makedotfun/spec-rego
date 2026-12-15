import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const examples = JSON.parse(readFileSync(new URL('../examples/L048-array-reverse-flatten.json', import.meta.url), 'utf8'));

for (const example of examples) {
  test(example.note, () => {
    const { expect } = example;
    if (expect.error) {
      assert.throws(() => rego(example), (error) => error.errors?.some(({ code, message }) =>
        code === expect.error.code && message.includes(expect.error.contains)));
    } else {
      assert.deepEqual(JSON.parse(rego(example)).map((row) => row.bindings ?? {}), expect.result);
    }
  });
}

test('both builtins preserve the source array and nested values', () => {
  const query = 'x := input; array.reverse(x, y); array.flatten(x, z)';
  const input = '[[],["a",["b"]],null,{"nested":[1]}]';
  const [{ bindings }] = JSON.parse(rego({ query, input }));
  assert.deepEqual(bindings, {
    x: [[], ['a', ['b']], null, { nested: [1] }],
    y: [{ nested: [1] }, null, ['a', ['b']], []],
    z: ['a', ['b'], null, { nested: [1] }],
  });
});
