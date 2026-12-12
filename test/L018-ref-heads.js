// L018-ref-heads: general ref heads (DESIGN.md "Rules and documents"). Expected outcomes are
// OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query = 'data.test.p = x', extra = {}) => rego({ modules, query, ...extra });
const bindings = (modules, query, extra) => JSON.parse(run(modules, query, extra))
  .map((row) => row.bindings ?? {});

function conflict(modules, query) {
  assert.throws(() => run(modules, query), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_conflict_error', 'object keys must be unique']);
    return true;
  });
}

test('a variable segment nests the value under each of its bindings', () => {
  const mod = 'package test\np[q].r := i if q := ["a", "b", "c"][i]\n';
  assert.deepEqual(bindings([mod]), [{ x: { a: { r: 0 }, b: { r: 1 }, c: { r: 2 } } }]);
  assert.deepEqual(bindings([mod], 'data.test.p.b.r = x'), [{ x: 1 }]);
  assert.deepEqual(bindings([mod], 'data.test.p[k].r = x'),
    [{ k: 'a', x: 0 }, { k: 'b', x: 1 }, { k: 'c', x: 2 }]);
});

test('variables in several segments, and a head with no value', () => {
  const mod = 'package test\np[q][r] if q := ["a", "b", "c"][r]\n';
  assert.deepEqual(bindings([mod]), [{ x: { a: { 0: true }, b: { 1: true }, c: { 2: true } } }]);
  assert.deepEqual(bindings([mod], 'data.test.p.b = x'), [{ x: { 1: true } }]);
});

test('a ground prefix: the rule set sits at p.q and builds under it', () => {
  const mod = 'package test\np.q[r].s := 1 if r := "foo"\np.q[r].s := 2 if r := "bar"\n';
  assert.deepEqual(bindings([mod], 'data.test.p.q[i].s = x'), [{ i: 'bar', x: 2 }, { i: 'foo', x: 1 }]);
  assert.deepEqual(bindings([mod]), [{ x: { q: { bar: { s: 2 }, foo: { s: 1 } } } }]);
});

test('a segment read from the input, and a keyword segment as a plain key', () => {
  const mod = 'package test\np[input.x].r := "foo"\nas.foo contains "a"\nas.foo contains "c" if true\n';
  assert.deepEqual(bindings([mod], 'data.test.p = x', { input: '{"x":"bar"}' }),
    [{ x: { bar: { r: 'foo' } } }]);
  assert.deepEqual(bindings([mod], 'data.test.as.foo = x', { input: '{"x":"bar"}' }),
    [{ x: ['a', 'c'] }]);
});

test('a contains leaf is a set, and a ground set rule unions with it', () => {
  const mod = `package test
p[q].r contains s if {
  x := ["a", "b", "c"]
  q := x[_]
  s := x[_]
  q != s
}
p.b.r contains "foo"
`;
  assert.deepEqual(bindings([mod]), [{
    x: { a: { r: ['b', 'c'] }, b: { r: ['a', 'c', 'foo'] }, c: { r: ['a', 'b'] } },
  }]);
  assert.deepEqual(bindings([mod], 'data.test.p.b.r.c = x'), [{ x: 'c' }]);
});

test('overlapping ground rules merge when they agree or stand apart', () => {
  const agree = 'package test\np[q].r := i if q := ["a", "b"][i]\np.a.r := 0\n';
  assert.deepEqual(bindings([agree]), [{ x: { a: { r: 0 }, b: { r: 1 } } }]);
  const apart = 'package test\np[q].r.s := i if q := ["a", "b"][i]\np.d.r := 3\np.e := 4\n';
  assert.deepEqual(bindings([apart]),
    [{ x: { a: { r: { s: 0 } }, b: { r: { s: 1 } }, d: { r: 3 }, e: 4 } }]);
});

test('conflicts: a repeated path, an overlap, and carving into a whole value', () => {
  conflict(['package test\np[q].r.s := i if q := ["a", "b", "b"][i]\n']);
  conflict(['package test\np[q].r.s := i if q := ["a", "b"][i]\np.a.r := 42\n']);
  conflict(['package test\np[q].r := v if { q := "q"; v := {"s": {"t": 1}} }\np.q.r.s.t := 42\n']);
  conflict(['package test\np[q].r := v if { q := "q"; v := {"s": {"t": 1}} }\np.q.r.s.u := 42\n']);
  conflict(['package test\np[x] contains 1 if x := "a"\np[x].q := 2 if x := "a"\n']);
});

test('no contribution is undefined, while a ground child still stands', () => {
  const empty = 'package test\np[x].q := 1 if { x := "a"; false }\n';
  assert.deepEqual(bindings([empty]), []);
  const child = `${empty}p.b.r := 2\n`;
  assert.deepEqual(bindings([child]), [{ x: { b: { r: 2 } } }]);
});

test('keys of any type, and a segment a dynamic head term binds', () => {
  const mod = 'package test\np[x][y] := 1 if { x := 1; y := true }\n';
  assert.deepEqual(bindings([mod]), [{ x: { 1: { true: 1 } } }]);
  const bound = 'package test\np[q].r := v if v := ["a", "b"][q]\n';
  assert.deepEqual(bindings([bound]), [{ x: { 0: { r: 'a' }, 1: { r: 'b' } } }]);
});
