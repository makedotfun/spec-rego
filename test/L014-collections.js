// L014-collections: array, object and set terms, evaluated as OPA v1.23.0 evaluates them.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const value = (query, data = '{}') => JSON.parse(rego({ query, data }))[0]?.expressions[0].value;
const text = (query, data = '{}') => rego({ query, data });

test('arrays keep their order, objects key on any value, sets hold composites', () => {
  assert.deepEqual(value('[3, 1, [2], {"a": {1, 2}}]'), [3, 1, [2], { a: [1, 2] }]);
  assert.deepEqual(value('{{1, 2}, {2, 3}, set(), [1], {"a": 1}}'), [[1], { a: 1 }, [], [1, 2], [2, 3]]);
  assert.deepEqual(value('{[1, 2]: "a", {1}: "b", null: "c"}'), { '[1,2]': 'a', '[1]': 'b', null: 'c' });
  assert.deepEqual(value('[]'), []);
  assert.deepEqual(value('{}'), {});
  assert.deepEqual(value('set()'), []);
});

test('a set or object evaluates in term order, so the first equal spelling stands', () => {
  assert.match(text('{data.x, 1.0}', '{"x":1}'), /"value":\[1\.0\]/);
  assert.match(text('{data.x: "a", 1.0: "b"}', '{"x":1}'), /"value":\{"1\.0":"a"\}/);
  assert.match(text('{1.0: "a", 1: "b"}'), /"value":\{"1\.0":"b"\}/);
  assert.match(text('{[data.x], [1.0]}', '{"x":1}'), /"value":\[\[1\.0\]\]/);
  // A variable and a ref sort before an array, object or set term (OPA's term order, not the value order).
  assert.match(text('{data.x, [1.0]}', '{"x":[1]}'), /"value":\[\[1\]\]/);
  assert.match(text('{[1.0], data.x}', '{"x":[1]}'), /"value":\[\[1\]\]/);
  assert.match(text('{data.x: "a", [1.0]: "b"}', '{"x":[1]}'), /"value":\{"\[1\]":"b"\}/);
  assert.match(text('x := [1]; {x, [1.0]}'), /"value":\[\[1\]\]/);
});

test('a repeated term-equal key or element is one, and its earlier value is not evaluated', () => {
  assert.deepEqual(value('{1: data.missing, 1.0: "b"}'), { 1: 'b' });
  assert.deepEqual(value('{1.0: data.missing, 1: "b"}'), { '1.0': 'b' });
  assert.match(text('{{1.0: "y"}, {1: "x", 1.0: "y"}}'), /"value":\[\{"1\.0":"y"\}\]/);
  assert.match(text('{{1.0}, {1, 1.0}}'), /"value":\[\[1\.0\]\]/);
});

test('elements bind variables and an undefined element is undefined', () => {
  assert.equal(JSON.parse(text('[data.a[i], data.a[j]]', '{"a":[7,8]}')).length, 4);
  assert.equal(text('[data.missing, 1]'), '[]');
  assert.equal(text('{"a": data.missing}'), '[]');
  assert.equal(text('{data.missing}'), '[]');
});

test('trailing commas are allowed, and a duplicate set element is one element', () => {
  assert.deepEqual(value('[1, 2,]'), [1, 2]);
  assert.deepEqual(value('{"a": 1,}'), { a: 1 });
  assert.deepEqual(value('{1, 1.0, 2,}'), [1, 2]);
});

test('collections are indexed where they stand, and bad forms are parse errors', () => {
  assert.equal(value('[1, 2][0]'), 1);
  assert.equal(value('{"a": [1, 2]}.a[1]'), 2);
  assert.equal(value('{1, 2}[2]'), 2);
  for (const query of ['[1 2]', '{"a": 1, 2}', '{1, "a": 2}', '[1,', '{1']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_parse_error', query);
  }
});
