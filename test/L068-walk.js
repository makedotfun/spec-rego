// L068-walk: walk: every [path, value] of a document, as a relation (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's: the root pair first with path [], then pre-order — array elements
// in index order, object values in key order, set elements in element order — a set element descended
// into, a composite object key not, duplicates kept, and the output unified against each pair, partly
// ground patterns and wildcards included. Array comprehensions collect the pairs where walk order
// itself is the point, since result rows are sorted.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The pairs of walk(expr), in walk order.
const pairs = (expr, opts = {}) => {
  const modules = [`package test\np := [pair | pair := walk(${expr})]`];
  const rows = JSON.parse(rego({ modules, query: 'data.test.p = x', ...opts }));
  return rows[0].bindings.x;
};
// The bindings of a query, one object a row.
const rows = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts })).map((row) => row.bindings ?? {});
const fails = (query, code, message) => {
  assert.throws(() => rego({ modules: [], query }), (err) => {
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
};

test('scalars and empty collections yield only the root pair', () => {
  assert.deepEqual(pairs('null'), [[[], null]]);
  assert.deepEqual(pairs('true'), [[[], true]]);
  assert.deepEqual(pairs('42'), [[[], 42]]);
  assert.deepEqual(pairs('"hi"'), [[[], 'hi']]); // a string is not walked into characters
  assert.deepEqual(pairs('[]'), [[[], []]]);
  assert.deepEqual(pairs('{}'), [[[], {}]]);
  assert.deepEqual(pairs('set()'), [[[], []]]);
});

test('arrays: pre-order, index paths, duplicates kept', () => {
  assert.deepEqual(pairs('[1, [2, 3], 4]'), [
    [[], [1, [2, 3], 4]],
    [[0], 1],
    [[1], [2, 3]],
    [[1, 0], 2],
    [[1, 1], 3],
    [[2], 4],
  ]);
  assert.deepEqual(pairs('[1, 1]'), [[[], [1, 1]], [[0], 1], [[1], 1]]);
  assert.deepEqual(pairs('[[[]]]'), [[[], [[[]]]], [[0], [[]]], [[0, 0], []]]);
});

test('objects: values in key order, nested objects descended pre-order', () => {
  assert.deepEqual(pairs('{"b": [2, {"d": 4, "c": 3}], "a": 1}'), [
    [[], { a: 1, b: [2, { c: 3, d: 4 }] }],
    [['a'], 1],
    [['b'], [2, { c: 3, d: 4 }]],
    [['b', 0], 2],
    [['b', 1], { c: 3, d: 4 }],
    [['b', 1, 'c'], 3],
    [['b', 1, 'd'], 4],
  ]);
});

test('object keys of every type order by type, then value; a composite key is not descended into', () => {
  assert.deepEqual(pairs('{2: "two", 10: "ten", 1: "one", true: "t", null: "n", "s": "str", [1]: "arr", {"k": 1}: "obj", {1, 2}: "set"}'), [
    [[], { 1: 'one', 10: 'ten', 2: 'two', '[1,2]': 'set', '[1]': 'arr', null: 'n', s: 'str', true: 't', '{"k":1}': 'obj' }],
    [[null], 'n'],
    [[true], 't'],
    [[1], 'one'],
    [[2], 'two'],
    [[10], 'ten'],
    [['s'], 'str'],
    [[[1]], 'arr'],
    [[{ k: 1 }], 'obj'],
    [[[1, 2]], 'set'],
  ]);
  // The key {"a": 1} appears in the path whole; no pair for the 1 inside the key.
  assert.deepEqual(pairs('{{"a": 1}: "x"}'), [[[], { '{"a":1}': 'x' }], [[{ a: 1 }], 'x']]);
});

test('a number key and value keep their spelling', () => {
  const modules = ['package test\np := [pair | pair := walk({1.50: 2.500, 1e3: 4})]'];
  const text = rego({ modules, query: 'data.test.p = x' });
  assert.ok(text.includes('[[1.50],2.500]'), text);
  assert.ok(text.includes('[[1e3],4]'), text);
});

test('sets: elements in element order, each descended into under itself as key', () => {
  assert.deepEqual(pairs('{{1, 2, 3}}'), [
    [[], [[1, 2, 3]]],
    [[[1, 2, 3]], [1, 2, 3]],
    [[[1, 2, 3], 1], 1],
    [[[1, 2, 3], 2], 2],
    [[[1, 2, 3], 3], 3],
  ]);
  assert.deepEqual(pairs('{"b", 2, null, true, [1], {"a": 1}, {3}}'), [
    [[], [null, true, 2, 'b', [1], { a: 1 }, [3]]],
    [[null], null],
    [[true], true],
    [[2], 2],
    [['b'], 'b'],
    [[[1]], [1]],
    [[[1], 0], 1],
    [[{ a: 1 }], { a: 1 }],
    [[{ a: 1 }, 'a'], 1],
    [[[3]], [3]],
    [[[3], 3], 3],
  ]);
});

test('paths collected early are not overwritten by later steps', () => {
  const modules = ['package test\np := [path | walk({"a": [{"b": 1}, {"c": 2}], "d": [3]}, [path, _])]'];
  const out = JSON.parse(rego({ modules, query: 'data.test.p = x' }))[0].bindings.x;
  assert.deepEqual(out, [[], ['a'], ['a', 0], ['a', 0, 'b'], ['a', 1], ['a', 1, 'c'], ['d'], ['d', 0]]);
});

test('the output unifies: variable, pattern, wildcard, partly ground and ground', () => {
  assert.deepEqual(rows('walk({"a": [10, 20]}, [p, v])').sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))), [
    { p: [], v: { a: [10, 20] } },
    { p: ['a'], v: [10, 20] },
    { p: ['a', 0], v: 10 },
    { p: ['a', 1], v: 20 },
  ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))));
  assert.deepEqual(rows('walk({"a": {"b": 2}, "c": 3}, [["a", k], v])'), [{ k: 'b', v: 2 }]);
  assert.deepEqual(rows('walk({"a": 1}, [["b"], v])'), []);
  assert.deepEqual(rows('walk({"a": 1}, [[], {"a": 1}])'), [{}]);
  assert.deepEqual(rows('walk({"a": 1}, [[], {"a": 2}])'), []);
  assert.deepEqual(rows('walk([[[]]], [[0, 0], v])'), [{ v: [] }]);
  // A wildcard path yields the same values, duplicates included, once an occurrence.
  const modules = ['package test\np := [v | walk([1, [1]], [_, v])]'];
  assert.deepEqual(JSON.parse(rego({ modules, query: 'data.test.p = x' }))[0].bindings.x, [[1, [1]], 1, [1], 1]);
  assert.equal(rows('walk([1, 1], [_, 1])').length, 2);
});

test('repeated variables in the output must agree', () => {
  assert.deepEqual(rows('walk([], [x, x])'), [{ x: [] }]);
  assert.deepEqual(rows('walk({"a": {"a": 1}, "b": {"c": 2}}, [[k, k], v])'), [{ k: 'a', v: 1 }]);
});

test('walk as a term: assignment, unification and a bare expression', () => {
  assert.deepEqual(rows('[p, v] := walk({"a": 1})').length, 2);
  assert.deepEqual(rows('x = walk("hi")'), [{ x: [[], 'hi'] }]);
  assert.deepEqual(rows('walk(1)'), [{}]);
  assert.deepEqual(rows('not walk(1, [[], 2])'), [{}]);
  assert.deepEqual(rows('not walk(1, [[], 1])'), []);
});

test('the operand comes from input and data; an undefined operand is undefined', () => {
  assert.deepEqual(pairs('input', { input: '{"x": [true, null]}' }), [
    [[], { x: [true, null] }],
    [['x'], [true, null]],
    [['x', 0], true],
    [['x', 1], null],
  ]);
  assert.deepEqual(rows('walk(data.missing, x)'), []);
  assert.deepEqual(rows('walk(input, x)'), []);
  // An operand with several values walks each of them.
  const got = rows('walk(data.a[i], [p, v])', { data: '{"a": [[1], [2, 3]]}' });
  assert.equal(got.length, 5);
  assert.ok(got.some((r) => r.i === 1 && JSON.stringify(r.p) === '[1]' && r.v === 3));
});

test('no operand type is refused, strict or not', () => {
  for (const expr of ['null', 'false', '1.5', '"s"', '[]', '{}', 'set()', '{"a": {1, [2]}}']) {
    assert.ok(pairs(expr).length >= 1, expr);
    assert.ok(pairs(expr, { strict: true }).length >= 1, expr);
  }
});

test('a deeply nested document walks to its leaf', () => {
  const depth = 2000;
  const input = `${'['.repeat(depth)}7${']'.repeat(depth)}`;
  const modules = ['package test\np := [path | walk(input, [path, 7])]'];
  const out = JSON.parse(rego({ modules, query: 'data.test.p = x', input }))[0].bindings.x;
  assert.equal(out.length, 1);
  assert.equal(out[0].length, depth);
  assert.ok(out[0].every((segment) => segment === 0));
});

test('arity and output shape are the type checker\'s errors', () => {
  fails('walk()', 'rego_type_error', 'walk: arity mismatch');
  fails('walk([1], x, y)', 'rego_type_error', 'walk: arity mismatch');
  fails('walk([1], [p])', 'rego_type_error', 'walk: invalid argument(s)');
  fails('walk([1], [p, v, w])', 'rego_type_error', 'walk: invalid argument(s)');
});
