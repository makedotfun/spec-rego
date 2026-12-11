// L006-result: resultSet and jsonOf. Canonical JSON: no spaces, object keys sorted by code point at every level,
// numbers as their exact text, a set as an array in compare order, an object with a non-string key under the JSON
// text of the key. Rows are sorted by their canonical text in code point order; `bindings` is omitted when empty.

import { strict as assert } from 'node:assert';
import { num } from '../src/core/number.js';
import { objectOf, setOf } from '../src/core/value.js';
import { resultSet, jsonOf } from '../src/result.js';
import { rego } from '../src/index.js';

// jsonOf: a RegoNumber keeps its exact text; strings are JSON-quoted; a RegoObject sorts its keys by code point.
assert.equal(jsonOf(num('1')), '1');
assert.equal(jsonOf(num('1.0')), '1.0');
assert.equal(jsonOf(num('1e3')), '1e3');
assert.equal(jsonOf('a'), '"a"');
assert.equal(jsonOf(null), 'null');
assert.equal(jsonOf(true), 'true');
assert.equal(jsonOf(objectOf([['b', num('1')], ['a', num('2')]])), '{"a":2,"b":1}');
assert.equal(jsonOf(objectOf([['z', objectOf([['b', num('1')], ['a', num('2')]])], ['a', num('0')]])), '{"a":0,"z":{"a":2,"b":1}}');
assert.equal(jsonOf(setOf([num('2'), num('1')])), '[1,2]');
assert.equal(jsonOf(objectOf([[num('1'), 'a']])), '{"1":"a"}');

// resultSet: rows sorted by canonical text; `bindings` omitted when the row binds nothing.
assert.equal(
  resultSet([{ expressions: [{ text: 'b', value: num('2') }] }, { expressions: [{ text: 'a', value: num('1') }] }]),
  '[{"expressions":[{"text":"a","value":1}]},{"expressions":[{"text":"b","value":2}]}]',
);
assert.equal(
  resultSet([{ bindings: { x: num('1') }, expressions: [{ text: 'x', value: num('1') }] }]),
  '[{"bindings":{"x":1},"expressions":[{"text":"x","value":1}]}]',
);
assert.equal(resultSet([]), '[]');

// End to end: rows come out sorted, bindings in compare order, an object with number keys under their JSON text.
assert.equal(
  rego({ input: '{"b": 2, "a": 1}', query: 'input[i]' }),
  '[{"bindings":{"i":"a"},"expressions":[{"text":"input[i]","value":1}]},{"bindings":{"i":"b"},"expressions":[{"text":"input[i]","value":2}]}]',
);
assert.equal(
  rego({ data: '{"a": [30, 10, 20]}', query: 'data.a[i]' }),
  '[{"bindings":{"i":0},"expressions":[{"text":"data.a[i]","value":30}]},{"bindings":{"i":1},"expressions":[{"text":"data.a[i]","value":10}]},{"bindings":{"i":2},"expressions":[{"text":"data.a[i]","value":20}]}]',
);
