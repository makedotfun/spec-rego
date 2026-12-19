import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { num } from '../src/core/number.js';
import { builtinOf } from '../src/core/registry.js';
import { arrayOf, equal, objectOf, setOf } from '../src/core/value.js';

const keep = (source, names) => builtinOf('object.filter').fn([source, names]);
const drop = (source, names) => builtinOf('object.remove').fn([source, names]);

test('selector values do not act as paths or impute missing values', () => {
  const query = 'a = object.filter(input, {"k":false,"m":0}); b = object.remove(input, ["k","k","m"])';
  const rows = JSON.parse(rego({ query, input: '{"k":{"id":4},"n":null}' }));
  assert.deepEqual(rows[0].bindings, { a: { k: { id: 4 } }, b: { n: null } });
});

test('array, set and object selectors partition a document by value equality', () => {
  const key = arrayOf([num('1.0')]), alias = arrayOf([num('1')]);
  const source = objectOf([[key, false], ['1', 'text'], [null, null]]);
  const wanted = objectOf([[alias, false], [null, null]]);
  for (const names of [arrayOf([alias, null, alias]), setOf([null, alias]), objectOf([[alias, true], [null, 'x']])]) {
    assert.ok(equal(keep(source, names), wanted));
    assert.deepEqual(drop(source, names).entries(), [['1', 'text']]);
  }
  assert.equal(source.size, 3);
});

test('large selector can supply the spelling for a matched key but never the value', () => {
  const source = objectOf([[num('1'), null]]);
  const more = arrayOf([num('1.0'), 'x']);
  assert.equal(keep(source, more).keys()[0].text, '1.0');
  assert.equal(keep(source, more).get(num('1')), null);
  assert.equal(keep(source, [num('1.0')]).keys()[0].text, '1');
  assert.equal(drop(source, more).size, 0);
});

test('empty and repeated selectors preserve the original nested value', () => {
  const value = objectOf([['inside', true]]);
  const source = objectOf([['outer', value]]);
  assert.equal(drop(source, []).get('outer'), value);
  assert.equal(keep(source, []).size, 0);
  assert.equal(keep(source, ['outer', 'outer']).get('outer'), value);
  assert.equal(keep(objectOf(), [null]).size, 0);
});

test('reports the first invalid operand with the exact operation name', () => {
  for (const name of ['object.filter', 'object.remove']) {
    const f = builtinOf(name).fn;
    assert.throws(() => f([false, null]), {
      code: 'eval_type_error', message: name + ': operand 1 must be object but got boolean',
    });
    assert.throws(() => f([objectOf(), 'x']), {
      code: 'eval_type_error', message: name + ': operand 2 must be one of {object, set, array} but got string',
    });
  }
});
