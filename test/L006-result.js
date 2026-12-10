import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { resultSet, jsonOf } from '../src/result.js';
import { parseJSON } from '../src/core/json.js';
import { setOf, objectOf } from '../src/core/value.js';

test('exact numbers, key order, sets and non-string object keys', () => {
  assert.equal(jsonOf(parseJSON('{"z":123456789012345678901234567890,"a":1.0}')),
    '{"a":1.0,"z":123456789012345678901234567890}');
  assert.equal(jsonOf(setOf([true, null, false])), '[null,false,true]');
  assert.equal(jsonOf(objectOf([[false, 'x']])), '{"false":"x"}');
});
test('rows sort, empty bindings omitted and undefined is empty', () => {
  assert.equal(resultSet([]), '[]');
  assert.equal(resultSet([{ expressions: [{ text: 'false', value: false }], bindings: {} }]),
    '[{"expressions":[{"text":"false","value":false}]}]');
  const rows = [true, false].map((value) => ({ expressions: [], bindings: { x: value } }));
  assert.equal(resultSet(rows), '[{"bindings":{"x":false},"expressions":[]},{"bindings":{"x":true},"expressions":[]}]');
});
