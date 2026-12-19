// G03 exercises the two public builtins together. The path array form keeps Rego key types.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { arrayOf, objectOf } from '../src/core/value.js';

function run(query, input, strict = true) {
  return JSON.parse(rego({ query, input: JSON.stringify(input), strict }));
}

function both(doc, paths, retained, removed) {
  const query = 'keep = json.filter(' + doc + ', ' + paths + '); rest = json.remove(' + doc + ', ' + paths + ')';
  const rows = run(query);
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0].bindings, { keep: retained, rest: removed });
}

test('empty paths have no segments, but slashes can select the empty key', () => {
  both('{"":1,"other":2}', '["",[]]', {}, { '': 1, other: 2 });
  both('{"":1,"other":2}', '["///"]', { '': 1 }, { other: 2 });
  both('{"a":{"":{"":3},"b":4}}', '["///a//"]', { a: { '': { '': 3 } } }, { a: { '': {}, b: 4 } });
});

test('decode ~1 before ~0 in pointers only, never split a decoded slash', () => {
  const doc = '{"a/b":{"~1":"safe","/":"other"},"a~1b":false}';
  both(doc, '["a~1b/~01",["a~1b"]]', { 'a/b': { '~1': 'safe' }, 'a~1b': false }, { 'a/b': { '/': 'other' } });
});

test('prefix dominates descendants in either order and across both path spellings', () => {
  for (const paths of ['["a","a/x"]','[["a","x"],"/a","a/x"]','{["a"],"a/y"}']) {
    both('{"a":{"x":1,"y":2},"b":3}', paths, { a: { x: 1, y: 2 } }, { b: 3 });
  }
});

test('unmatched child containers stay empty on filter; traversed scalars stay intact', () => {
  both('{"q":{},"s":false,"a":[null],"b":null,"v":"x"}',
    '["q/none","s/none","a/0/none","b/none","v/none"]',
    { q: {}, s: false, a: [null], b: null, v: 'x' }, { q: {}, s: false, a: [null], b: null, v: 'x' });
});

test('array matches use original, canonical string positions and compact in document order', () => {
  both('{"a":[true,0,1,false,null]}', '["a/4","a/0","a/00","a/03",["a",1],"a/2","a/2"]',
    { a: [true,1,null] }, { a: [0,false] });
  both('{"a":[{"x":1},{"b":2}]}', '["a/1/b","a/0/z"]',
    { a: [{}, { b: 2 }] }, { a: [{ x: 1 }, {}] });
});

test('arbitrary keys compare by Rego value instead of JavaScript identity', () => {
  both('{1:"n","1":"s",true:"t",null:"none",[1]:0}', '[[1.0],[true],[null],[[1]]]',
    { '1': 'n', true: 't', null: 'none', '[1]': 0 }, { '1': 's' });
  both('{{"x":2,"y":3}:{"v":9,"w":8}}', '[[{"y":3,"x":2},"v"]]',
    { '{"x":2,"y":3}': { v: 9 } }, { '{"x":2,"y":3}': { w: 8 } });
});

test('sets are addressed by member and re-deduplicated after selecting child fields', () => {
  both('{"s":{1,"1",null,true}}', '{["s",1],["s",true]}', { s: [true,1] }, { s: [null,'1'] });
  both('{"s":{{"a":0,"b":2},{"a":0,"b":3}}}', '[["s",{"a":0,"b":2},"a"],["s",{"a":0,"b":3},"a"]]',
    { s: [{ a: 0 }] }, { s: [{ b: 2 }, { b: 3 }] });
});

test('strict dynamic inputs fail in operand order, non-strict calls are undefined', () => {
  for (const op of ['json.filter','json.remove']) {
    const query = 'x = ' + op + '(input.doc, input.paths)';
    for (const [doc,paths,reason] of [
      [0, null, 'operand 1 must be object but got number'],
      [{}, true, 'operand 2 must be one of {set, array} but got boolean'],
      [{}, ['a',null], 'operand 2 must be one of {set, array} containing string paths or array of path segments but got null'],
    ]) {
      assert.throws(() => run(query, { doc, paths }), {
        code: 'eval_type_error', message: op + ': ' + reason,
      });
      assert.deepEqual(run(query, { doc, paths }, false), []);
    }
  }
});

test('deep projections do not use the JavaScript call stack and leave input alone', () => {
  const count = 12000;
  let cur = 'leaf';
  for (let i = 0; i < count; i++) cur = arrayOf([cur]);
  const source = objectOf([['top',cur]]);
  const paths = arrayOf(['top' + '/0'.repeat(count)]);
  const walk = (value, n) => {
    for (let i = 0; i < n; i++) value = value[0];
    return value;
  };
  const keep = builtinOf('json.filter').fn([source, paths]);
  const rest = builtinOf('json.remove').fn([source, paths]);
  assert.equal(walk(keep.get('top'), count), 'leaf');
  assert.deepEqual(walk(rest.get('top'), count - 1), []);
  assert.equal(walk(source.get('top'), count), 'leaf');
});
