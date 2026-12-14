// L018-ref-heads: General ref heads (`p[q].r := v`, `p[q] contains r`, keyword refs)
// matched against OPA v1.23.0 outcomes.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, val) =>
  `[{"bindings":{"x":${val}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('keyword refs across rule heads, bodies, and functions', () => {
  const keywords = [
    'as', 'contains', 'default', 'else', 'every', 'false', 'if',
    'import', 'in', 'not', 'null', 'package', 'some', 'true', 'with',
  ];
  for (const kw of keywords) {
    const mod = [
      'package test',
      `p if {\n  ${kw}.foo == {"a", "c"}\n  foo.${kw} == {"a", "c"}\n}`,
      `${kw}.foo contains "a"`,
      `${kw}.foo contains "b" if false`,
      `${kw}.foo contains "c" if true`,
      `foo.${kw} contains "a"`,
      `foo.${kw} contains "b" if false`,
      `foo.${kw} contains "c" if true`,
    ].join('\n');
    assert.equal(run([mod], 'data.test.p = x'), bound('data.test.p = x', 'true'));
  }
});

test('general single-value and boolean ref heads with deep queries', () => {
  const single = 'package test\np[q].r := i if q := ["a", "b", "c"][i]';
  assert.equal(
    run([single], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":0},"b":{"r":1},"c":{"r":2}}'),
  );
  const multi = 'package test\np[q][r] if q := ["a", "b", "c"][r]';
  assert.equal(
    run([multi], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"0":true},"b":{"1":true},"c":{"2":true}}'),
  );
  assert.equal(run([multi], 'data.test.p.b = x'), bound('data.test.p.b = x', '{"1":true}'));
  assert.equal(run([multi], 'data.test.p.b[1] = x'), bound('data.test.p.b[1] = x', 'true'));
  const iter = 'package test\np.q[r].s := 1 if r := "foo"\np.q[r].s := 2 if r := "bar"';
  assert.equal(
    run([iter], 'data.test.p.q[i].s = x'),
    '[{"bindings":{"i":"bar","x":2},"expressions":[{"text":"data.test.p.q[i].s = x","value":true}]},'
      + '{"bindings":{"i":"foo","x":1},"expressions":[{"text":"data.test.p.q[i].s = x","value":true}]}]',
  );
});

test('overlapping ref heads, static rules, partial objects, and conflicts', () => {
  const okOverlap = 'package test\np[q].r.s := i if q := ["a", "b", "c"][i]\np.d.r := 3\np.e := 4';
  assert.equal(
    run([okOverlap], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":{"s":0}},"b":{"r":{"s":1}},"c":{"r":{"s":2}},"d":{"r":3},"e":4}'),
  );
  const mixObj = 'package test\np[q].r := 1 if q := "a"\np[k] := 2 if k := "b"\np[k] := {"r": 1} if k := "a"';
  assert.equal(run([mixObj], 'data.test.p = x'), bound('data.test.p = x', '{"a":{"r":1},"b":2}'));
  assert.throws(
    () => run(['package test\np[q].r.s := i if q := ["a", "b", "c", "b"][i]'], 'data.test.p = x'),
    (e) => e.code === 'eval_conflict_error',
  );
  assert.throws(
    () => run(['package test\np[q].r := {"s": {"t": 1}} if { q := "q" }\np.q.r.s.u := 42'], 'data.test.p = x'),
    (e) => e.code === 'eval_conflict_error',
  );
  assert.throws(
    () => run(['package test\np.q.r := 1\np.q[s] := 2 if s := "r"'], 'data.test.p.q = x'),
    (e) => e.code === 'eval_conflict_error' && e.message.includes('object keys must be unique'),
  );
  assert.throws(
    () => run(['package test\np[q] := {"r": 1} if q := "a"\np[q].r := 1 if q := "a"'], 'data.test.p = x'),
    (e) => e.code === 'eval_conflict_error',
  );
});

test('deep query avoids unrelated sibling conflict and preserves deep conflict', () => {
  const mod = 'package test\np[q].r := i if q := ["a", "b", "b"][i]\np.c.r := 99';
  assert.equal(run([mod], 'data.test.p.a.r = x'), bound('data.test.p.a.r = x', '0'));
  assert.equal(run([mod], 'data.test.p.c.r = x'), bound('data.test.p.c.r = x', '99'));
  assert.equal(run([mod], 'data.test.p.missing = x'), '[]');
  assert.throws(() => run([mod], 'data.test.p.b.r = x'), (e) => e.code === 'eval_conflict_error');
  const shallow = 'package test\np[q].r := {"s": {"t": 1}} if q := "q"\np.q.r.s.u := 42';
  assert.throws(() => run([shallow], 'data.test.p.q.r.s.u = x'), (e) => e.code === 'eval_conflict_error');
});

test('partial-set ref heads, empty sets, non-string keys, head-bound vars, and strict errors', () => {
  const setMod = [
    'package test',
    'p[q].r contains s if { x := ["a", "b", "c"]; q := x[_]; s := x[_]; q != s }',
    'p.b.r contains "foo"',
  ].join('\n');
  assert.equal(
    run([setMod], 'data.test.p = x'),
    bound('data.test.p = x', '{"a":{"r":["b","c"]},"b":{"r":["a","c","foo"]},"c":{"r":["a","b"]}}'),
  );
  assert.equal(run([setMod], 'data.test.p.b.r.c = x'), bound('data.test.p.b.r.c = x', '"c"'));
  const emptySet = 'package test\np[q].r contains 1 if { false; q := "a" }\np.a.r contains 2 if false';
  assert.equal(run([emptySet], 'data.test.p = x'), bound('data.test.p = x', '{}'));
  assert.equal(
    run(['package test\np[input.a[i]].r := i'], 'data.test.p = x', { input: '{"a":["x","y"]}' }),
    bound('data.test.p = x', '{"x":{"r":0},"y":{"r":1}}'),
  );
  assert.equal(
    run(['package test\np[q].r := q if q := [1, true, null, [1,2]][_]'], 'data.test.p = x'),
    bound('data.test.p = x', '{"1":{"r":1},"[1,2]":{"r":[1,2]},"null":{"r":null},"true":{"r":true}}'),
  );
  const divMod = 'package test\np[q].r := 1 / input.xs[i] if q := input.keys[i]';
  const divIn = '{"keys":["a","b","c"],"xs":[2,0,1]}';
  assert.equal(
    run([divMod], 'data.test.p = x', { input: divIn, strict: false }),
    bound('data.test.p = x', '{"a":{"r":0.5},"c":{"r":1}}'),
  );
  assert.throws(
    () => run([divMod], 'data.test.p = x', { input: divIn, strict: true }),
    (e) => e.code === 'eval_builtin_error',
  );
  assert.throws(
    () => run(['package test\np[x].a := 1 if x := "k1"\np[x].a contains 2 if x := "k2"'], 'data.test.p = x'),
    (e) => e.code === 'rego_type_error',
  );
  assert.throws(
    () => run(['package test\np[x].a := 1 if x := "k1"\np[y] contains 2 if y := "k2"'], 'data.test.p = x'),
    (e) => e.code === 'rego_type_error',
  );
  assert.equal(
    run(['package test\np[x].a := 1 if x := "k1"\np[x].b contains 2 if x := "k2"'], 'data.test.p = x'),
    bound('data.test.p = x', '{"k1":{"a":1},"k2":{"b":[2]}}'),
  );
});

