// L068-walk: `walk(x, [path, value])` tests verified against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evalMod(mod, query = 'data.t.p') {
  const rows = JSON.parse(rego({ modules: [mod], query }));
  return rows.length === 0 ? undefined : rows[0].expressions[0].value;
}

test('walk emits [ [], scalar ] and handles empty containers', () => {
  for (const [lit, val] of [['1', 1], ['false', false], ['null', null], ['"hi"', 'hi']]) {
    assert.deepEqual(evalMod(`package t\np := [x | walk(${lit}, x)]`), [[[], val]]);
    assert.deepEqual(evalMod(`package t\np contains x if walk(${lit}, [_, x])`), [val]);
  }
  assert.deepEqual(evalMod('package t\np := [x | walk([], x)]'), [[[], []]]);
  assert.deepEqual(evalMod('package t\np := [x | walk({}, x)]'), [[[], {}]]);
  assert.deepEqual(evalMod('package t\np := [x | walk(set(), x)]'), [[[], []]]);
});

test('walk traverses arrays, objects, sets, and nested documents in OPA order', () => {
  assert.deepEqual(
    evalMod('package t\np := [x | walk([10, 20], x)]'),
    [[[], [10, 20]], [[0], 10], [[1], 20]],
  );
  assert.deepEqual(
    evalMod('package t\np := [x | walk({"b": 1, "a": 2, "10": 3}, x)]'),
    [[[], { 10: 3, a: 2, b: 1 }], [['10'], 3], [['a'], 2], [['b'], 1]],
  );
  assert.deepEqual(
    evalMod('package t\np := [x | walk({"b", "a", 1}, x)]'),
    [[[], [1, 'a', 'b']], [[1], 1], [['a'], 'a'], [['b'], 'b']],
  );
  assert.deepEqual(
    evalMod('package t\np := [x | walk({"b": [1, 2], "a": {"y": 3, "x": 4}}, x)]'),
    [
      [[], { a: { x: 4, y: 3 }, b: [1, 2] }],
      [['a'], { x: 4, y: 3 }],
      [['a', 'x'], 4],
      [['a', 'y'], 3],
      [['b'], [1, 2]],
      [['b', 0], 1],
      [['b', 1], 2],
    ],
  );
  assert.deepEqual(
    evalMod('package t\np contains x if walk({{1, 2, 3}}, x)'),
    [[[], [[1, 2, 3]]], [[[1, 2, 3]], [1, 2, 3]], [[[1, 2, 3], 1], 1], [[[1, 2, 3], 2], 2], [[[1, 2, 3], 3], 3]],
  );
});

test('walk supports destructuring, partial paths, immutability, and deep nesting', () => {
  const partialMod = [
    'package t',
    'q := {"a": [{"b": {"foo": 1, "bar": 2}}, {"b": {"baz": 3, "qux": 4}}]}',
    'p contains [k1, k2, x] if walk(q, [["a", k1, "b", k2], x])',
  ].join('\n');
  assert.deepEqual(
    evalMod(partialMod),
    [[0, 'bar', 2], [0, 'foo', 1], [1, 'baz', 3], [1, 'qux', 4]],
  );
  const assignMod = [
    'package t',
    'src := {"a": [{"b": [{"c": [{"aa": "AA"}, {"bb": "BB"}, {"cc": "CC"}]}]}]}',
    'p := {path: value | [path, value] := walk(src); value == "AA"}',
  ].join('\n');
  assert.deepEqual(evalMod(assignMod), { '["a",0,"b",0,"c",0,"aa"]': 'AA' });
  const sameMod = [
    'package t',
    'obj := {"bar": "baz", "qux": [1, {"p": "rego"}, {1, 2, {"a": "b"}}]}',
    'with_path contains value if walk(obj, [_, value])',
    'from_fn contains value if { [_, value] := walk(obj) }',
    'p := with_path == from_fn',
  ].join('\n');
  assert.equal(evalMod(sameMod), true);

  let deep = 42;
  for (let i = 0; i < 500; i += 1) deep = [deep];
  const deepMod = `package t\np := count([x | walk(${JSON.stringify(deep)}, x)])`;
  assert.equal(evalMod(deepMod), 501);
});
