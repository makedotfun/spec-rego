// L018-ref-heads: general ref heads (DESIGN.md "Rules and documents"). A ref rule set's value is the object
// its definitions' (head path, value) entries build, merged with the documents under its node.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('a ref head builds an object from its dynamic segments', () => {
  const modules = ['package test\np[q].r := i if q := ["a", "b", "c"][i]'];
  assert.equal(
    run(modules, 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":0},"b":{"r":1},"c":{"r":2}}'),
  );
  assert.equal(run(modules, 'data.test.p.b = x'), bound('data.test.p.b = x', '{"r":1}'));
});

test('entries whose paths diverge merge; equal values at one path agree', () => {
  const modules = [
    'package test\np[q].r := i if q := ["a", "b", "c"][i]\n\np.a.r := 0',
    'package test\np[q].r := 1 if q := "a"\np.a.s := 2',
  ];
  assert.equal(
    run([modules[0]], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":0},"b":{"r":1},"c":{"r":2}}'),
  );
  assert.equal(
    run([modules[1]], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":1,"s":2}}'),
  );
});

test('a rule value is whole: a deeper path into it, or a different value at its path, conflicts', () => {
  const inject = [
    'package test\np[q].r := v if {\n\tq := "q"\n\tv := {"s": {"t": 1}}\n}\n\np.q.r.s.u := 42',
  ];
  assert.throws(
    () => run(inject, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
  const clash = ['package test\np[q].r := {"s": 1} if q := "a"\np[q].r := {"t": 2} if q := "a"'];
  assert.throws(
    () => run(clash, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
  const completeWhole = ['package test\np[q].r := 1 if q := "a"\np.a := {"s": 2}'];
  assert.throws(
    () => run(completeWhole, 'data.test.p = x'),
    (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique',
  );
});

test('a contains ref head unions its members with a set rule under the same key', () => {
  const modules = [
    'package test\np[q] contains r if {\n\tx := ["a", "b", "c"]\n\tq := x[_]\n\tr := x[_]\n\tq != r\n}\n\np.b contains "foo"',
  ];
  assert.equal(
    run(modules, 'data.test.p = x'),
    bound('data.test.p = x', '{"a":["b","c"],"b":["a","c","foo"],"c":["a","b"]}'),
  );
  const deep = [
    'package test\np[q].r contains s if {\n\tx := ["a", "b", "c"]\n\tq := x[_]\n\ts := x[_]\n\tq != s\n}\n\np.b.r contains "foo"',
  ];
  assert.equal(run(deep, 'data.test.p.b.r.c = x'), bound('data.test.p.b.r.c = x', '"c"'));
});

test('an unbound variable in a deep query ranges over the ref value', () => {
  const modules = ['package test\np.q[r].s := 1 if r := "foo"\n\np.q[r].s := 2 if r := "bar"'];
  const out = JSON.parse(run(modules, 'data.test.p.q[i].s = x'));
  const rows = out.map((row) => row.bindings).sort((a, b) => (a.i < b.i ? -1 : 1));
  assert.deepEqual(rows, [
    { i: 'bar', x: 2 },
    { i: 'foo', x: 1 },
  ]);
});

test('a head term may read input, and a rule that never holds leaves the document undefined', () => {
  const modules = ['package test\np[input.x].r := "foo"'];
  assert.equal(
    run(modules, 'data.test.p = x', { input: '{"x": "bar"}' }),
    bound('data.test.p = x', '{"bar":{"r":"foo"}}'),
  );
  assert.equal(run(['package test\np[q].r := 1 if {\n\tq := "a"\n\tfalse\n}'], 'data.test.p = x'), '[]');
});
