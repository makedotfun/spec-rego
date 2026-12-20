// L049-sets: `&`, `|`, intersection, union (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's; sets in a result bind as JSON arrays in compare() order.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input, strict) => rego({ query, input, strict });
const bound = (query, input, strict) =>
  JSON.parse(run(query, input, strict)).map((row) => row.bindings?.x);
const fails = (query, input, message) => {
  assert.throws(() => run(query, input, true), (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, message);
    return true;
  });
};

test('& keeps the common elements and | every element, empty sets included', () => {
  assert.deepEqual(bound('x := {1, 2, 3} & {2, 3, 4}'), [[2, 3]]);
  assert.deepEqual(bound('x := {1, 2} & {3, 4}'), [[]]);
  assert.deepEqual(bound('x := set() & {1}'), [[]]);
  assert.deepEqual(bound('x := {1} & set()'), [[]]);
  assert.deepEqual(bound('x := {1, 2} | {2, 3}'), [[1, 2, 3]]);
  assert.deepEqual(bound('x := set() | {1}'), [[1]]);
  assert.deepEqual(bound('x := {1} | set()'), [[1]]);
  assert.deepEqual(bound('x := set() | set()'), [[]]);
  assert.deepEqual(bound('x := {"b", "a"} & {"a", "c"}'), [['a']]);
  assert.deepEqual(bound('x := {null, true, 1, "a", [1], {"k": 1}, {1}} | {false}'),
    [[null, false, true, 1, 'a', [1], { k: 1 }, [1]]]);
  assert.deepEqual(bound('x := {{1, 2}, {3}} & {{3}, {1, 2}}'), [[[1, 2], [3]]]);
  assert.deepEqual(bound('x := {1, 2} & {2, 3} | {4}'), [[2, 4]]);
});

test('membership is by value, and the element reached first keeps its spelling', () => {
  assert.deepEqual(bound('x := {1.0, 2} & {1, 3}'), [[1]]);
  assert.match(run('x := {1.0, 2} & {1, 3}'), /"x":\[1\.0\]/);
  assert.match(run('x := {1, 2} & {1.0, 3}'), /"x":\[1\]/);
  assert.match(run('x := {1.0, 2} | {1, 3}'), /"x":\[1\.0,2,3\]/);
  assert.match(run('x := {1, 2} | {1.0, 3}'), /"x":\[1,2,3\]/);
  assert.deepEqual(bound('x := {{1, 2}} & {{1.0, 2.0}}'), [[[1, 2]]]);
  assert.deepEqual(bound('x := {{"a": 1}} | {{"a": 1.0}}'), [[{ a: 1 }]]);
});

test('intersection and union over a set of sets, the empty set of sets included', () => {
  assert.deepEqual(bound('x := intersection(set())'), [[]]);
  assert.deepEqual(bound('x := union(set())'), [[]]);
  assert.deepEqual(bound('x := intersection({{1, 2}})'), [[1, 2]]);
  assert.deepEqual(bound('x := union({{1, 2}})'), [[1, 2]]);
  assert.deepEqual(bound('x := intersection({set(), {1, 2}})'), [[]]);
  assert.deepEqual(bound('x := union({set(), {1, 2}})'), [[1, 2]]);
  assert.deepEqual(bound('x := intersection({{1, 2, 3}, {2, 3, 4}, {3, 4, 5}})'), [[3]]);
  assert.deepEqual(bound('x := union({{1, 2}, {3}, {2, 4}})'), [[1, 2, 3, 4]]);
  assert.deepEqual(bound('x := intersection({{"a", "b"}, {"b", "c"}, {"b"}})'), [['b']]);
  // The outer set iterates in compare() order, so {1, 2} is reached before {1.0, 9}.
  assert.match(run('x := intersection({{1.0, 9}, {1, 2}})'), /"x":\[1\]/);
  assert.match(run('x := union({{1.0, 9}, {1, 2}})'), /"x":\[1,2,9\]/);
  assert.deepEqual(bound('intersection({{1, 2}, {2, 3}}, x)'), [[2]]);
  assert.deepEqual(bound('union({{1}, {2}}, x)'), [[1, 2]]);
});

test('in rules, over documents, and with an undefined operand', () => {
  const modules = ['package test\np := {1, 2, 3} & {v | some v in input.keep}\nq := union({p, {4}})\n'];
  const out = rego({ modules, query: 'data.test.q = x', input: '{"keep":[2,3]}' });
  assert.deepEqual(JSON.parse(out).map((row) => row.bindings.x), [[2, 3, 4]]);
  assert.deepEqual(bound('x := input.missing & {1}', '{}'), []);
  assert.deepEqual(bound('x := {1} | input.missing', '{}'), []);
  assert.deepEqual(bound('x := intersection(input.missing)', '{}'), []);
});

test('a wrong operand type is eval_type_error, left operand first', () => {
  fails('x := input.a & {1}', '{"a":1}', 'and: operand 1 must be set but got number');
  fails('x := {1} & input.a', '{"a":"s"}', 'and: operand 2 must be set but got string');
  fails('x := input.a | input.b', '{"a":[],"b":1}', 'or: operand 1 must be set but got array');
  fails('x := {1} | input.a', '{"a":{}}', 'or: operand 2 must be set but got object');
  fails('x := {1} | input.a', '{"a":true}', 'or: operand 2 must be set but got boolean');
  fails('x := {1} | input.a', '{"a":null}', 'or: operand 2 must be set but got null');
  fails('x := intersection(input.a)', '{"a":[1]}',
    'intersection: operand 1 must be set but got array');
  fails('x := union(input.a)', '{"a":1}', 'union: operand 1 must be set but got number');
});

test('a non-set element of a set of sets is named in iteration order', () => {
  fails('x := intersection({input.a, {1}})', '{"a":2}',
    'intersection: operand 1 must be set of sets but got set containing number');
  fails('x := union({input.a, "s", {1}})', '{"a":2}',
    'union: operand 1 must be set of sets but got set containing number');
  fails('x := union({input.a, {1}})', '{"a":"s"}',
    'union: operand 1 must be set of sets but got set containing string');
  fails('x := intersection({input.a, set()})', '{"a":[1]}',
    'intersection: operand 1 must be set of sets but got set containing array');
});

test('without strict builtin errors a bad operand only leaves the call undefined', () => {
  assert.deepEqual(bound('x := input.a & {1}', '{"a":1}'), []);
  assert.deepEqual(bound('x := union({input.a})', '{"a":1}'), []);
});
