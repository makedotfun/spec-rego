import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function filtered(source, paths) {
  const query = `json.filter(${source}, ${paths})`;
  return JSON.parse(rego({ query }))[0].expressions[0].value;
}

test('filter folds overlapping roots and decodes only string pointers', () => {
  const source = '{"a/b":{"~":1,"s":2},"a~1b":3,"other":4}';
  const paths = '["/a~1b/~0", ["a~1b"], "a~1b", "a~1b/s"]';
  assert.deepEqual(filtered(source, paths), { 'a/b': { '~': 1, s: 2 }, 'a~1b': 3 });
});

test('distinguish an empty path, an empty key and an interior empty segment', () => {
  const doc = '{"":1,"a":{"":2,"b":3}}';
  assert.deepEqual(filtered(doc, '["", []]'), {});
  assert.deepEqual(filtered(doc, '["/"]'), { '': 1 });
  assert.deepEqual(filtered(doc, '["///a/"]'), { a: { '': 2 } });
});

test('escapes are decoded once and slashes inside a segment remain literal', () => {
  const doc = '{"~1":1,"/":2,"a/b":3,"~x":4,"a":{"b":5}}';
  assert.deepEqual(filtered(doc, '{"~01", ["a/b"], "~x"}'), { '~1': 1, 'a/b': 3, '~x': 4 });
});

test('array keys use canonical decimal strings and preserve source order', () => {
  const doc = '{"a":[null,1,false,3,4]}';
  assert.deepEqual(filtered(doc, '["a/2", "a/01", "a/0", ["a",3], "a/-"]'), { a: [null, false] });
});

test('a failed descent keeps the matched prefix, even at a scalar', () => {
  const paths = '["a/no", "b/5", "c/more", "d/x", "missing"]';
  assert.deepEqual(filtered('{"a":{"x":2},"b":[2],"c":false,"d":null}', paths),
    { a: {}, b: [], c: false, d: null });
});

test('filter a set by the value of each member, then coalesce equal projections', () => {
  const doc = '{"s":{{"k":1,"j":2},{"j":1,"k":1},"unrelated"}}';
  const paths = '[["s",{"j":2,"k":1},"k"],["s",{"k":1,"j":1},"k"]]';
  assert.deepEqual(filtered(doc, paths), { s: [{ k: 1 }] });
});

test('a numeric path key is distinct from its spelling as a string', () => {
  const doc = '{1:"number", "1":"string", true:3, [1,2]:4}';
  assert.deepEqual(filtered(doc, '[[1],[true],[[1,2]]]'), { '1': 'number', true: 3, '[1,2]': 4 });
  assert.deepEqual(filtered(doc, '["1"]'), { '1': 'string' });
});

test('exact decimal keys keep their OPA spelling on both sides of the intersection', () => {
  assert.deepEqual(filtered('{1.00:1}', '[[1.0]]'), { '1.00': 1 });
  assert.deepEqual(filtered('{1.00:1}', '[[1.0],[1],[2]]'), { '1.0': 1 });
});

test('validate the operand before any traversal, even with no keys to visit', () => {
  const query = 'json.filter({}, input)';
  const input = '["ok", 1]';
  assert.equal(rego({ query, input }), '[]');
  assert.throws(() => rego({ query, input, strict: true }), {
    code: 'eval_type_error',
    message: 'json.filter: operand 2 must be one of {set, array} containing string paths or array of path segments but got number',
  });
});
