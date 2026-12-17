import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function run(example) {
  return JSON.parse(rego({
    modules: example.modules,
    data: example.data,
    query: example.query,
    strict: example.strict,
    ...(example.input === undefined ? {} : { input: example.input }),
  }));
}

test('generated L050 public examples pass through the public API', () => {
  const cases = JSON.parse(readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), '../examples/L050-object-get-keys.json'), 'utf8'));
  assert.equal(cases.length, 24);
  for (const example of cases) {
    if (example.expect.error) {
      assert.throws(() => run(example), (e) => e.code === example.expect.error.code && e.message.includes(example.expect.error.contains), example.id);
    } else {
      assert.deepEqual(run(example).map((row) => row.bindings ?? {}), example.expect.result, example.id);
    }
  }
});

test('object.get path traversal edge cases return the default', () => {
  const q = (expr) => JSON.parse(rego({ query: expr }))[0].expressions[0].value;
  assert.equal(q('object.get({"a": [10, 20]}, ["a", 1], 9)'), 20);
  assert.equal(q('object.get({"a": [10, 20]}, ["a", 2], 9)'), 9);
  assert.equal(q('object.get({"a": [10, 20]}, ["a", -1], 9)'), 9);
  assert.equal(q('object.get({"a": [10, 20]}, ["a", 0.5], 9)'), 9);
  assert.equal(q('object.get({"a": [10, 20]}, ["a", "0"], 9)'), 9);
  assert.equal(q('object.get({"a": {1, 2}}, ["a", 1], 9)'), 9);
  assert.equal(q('object.get({"a": null}, ["a", "b"], 9)'), 9);
  assert.equal(q('object.get({[1, 2]: "x"}, [1, 2], 9)'), 9);
  assert.deepEqual(q('object.get({"a": 1}, [], 9)'), { a: 1 });
  assert.equal(q('object.get({"a": 1}, "a", 9)'), 1);
  assert.deepEqual(q('object.keys({"b": 1, "a": 2})'), ['a', 'b']);
  assert.deepEqual(q('object.keys({})'), []);
  assert.equal(q('object.keys({"b": 1, "a": 2}) = {"a", "b"}'), true);
});
