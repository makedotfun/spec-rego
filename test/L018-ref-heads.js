// L018-ref-heads: general ref heads `p.q[x].r := v`, `a.b contains x`, variables anywhere in a
// head (DESIGN.md "Rules and documents"). A ref rule set's document is the merge of its rules'
// contributions and the documents under its node; a conflict anywhere is OPA's
// `object keys must be unique`; a query that reads one ground key asks only for that key.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, query, extra = {}) => rego({ modules, query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;
const conflict = (err) => err.code === 'eval_conflict_error' && err.message === 'object keys must be unique';

test('ref value rules: one variable, several, deep, and no value', () => {
  const single = ['package test\np.q["a"].r := 1'];
  assert.equal(run(single, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":{"r":1}}}'));
  assert.equal(run(single, 'x := data.test.p.q.a.r'), bound('x := data.test.p.q.a.r', '1'));
  const multi = ['package test\np.q[x].r := x if { x := 1 }'];
  assert.equal(run(multi, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"1":{"r":1}}}'));
  const novalue = ['package test\np.q[x].r if { x := 1 }'];
  assert.equal(run(novalue, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"1":{"r":true}}}'));
  const two = ['package test\np.q[x].r := 1 if { x := "a" }\np.q[y].r := 1 if { y := "a" }'];
  assert.equal(run(two, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":{"r":1}}}'));
});

test('ref value rules: input, call and ref segments, and a value that binds a segment', () => {
  const input = ['package test\np[input.k].r := 1'];
  assert.equal(
    run(input, 'x := data.test.p', { input: '{"k":"a"}' }),
    bound('x := data.test.p', '{"a":{"r":1}}'),
  );
  const call = ['package test\nf(x) := "k" if { x == 1 }\np[f(1)].r := 1'];
  assert.equal(run(call, 'x := data.test.p'), bound('x := data.test.p', '{"k":{"r":1}}'));
  const ref = ['package test\nz := "k"\np[z].r := 1'];
  assert.equal(run(ref, 'x := data.test.p'), bound('x := data.test.p', '{"k":{"r":1}}'));
  const binds = ['package test\np[k] := input.o[k] if { k := "a" }'];
  assert.equal(
    run(binds, 'x := data.test.p', { input: '{"o":{"a":5}}' }),
    bound('x := data.test.p', '{"a":5}'),
  );
});

test('ref contains rules: shallow, deep, and a set leaf that unions with a set child', () => {
  const shallow = ['package test\na.b contains x if { x := 1 }'];
  assert.equal(run(shallow, 'x := data.test.a'), bound('x := data.test.a', '{"b":[1]}'));
  const deep = ['package test\na.b[x] contains y if { x := "k"; y := 2 }'];
  assert.equal(run(deep, 'x := data.test.a'), bound('x := data.test.a', '{"b":{"k":[2]}}'));
  const multi = ['package test\na.b contains "x"\na.b contains "y"'];
  assert.equal(run(multi, 'x := data.test.a'), bound('x := data.test.a', '{"b":["x","y"]}'));
  const union = ['package test\np.q[x] contains 1 if { x := "a" }\np.q.a contains 2'];
  assert.equal(run(union, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":[1,2]}}'));
  const setval = ['package test\np.q[x] contains 1 if { x := "a" }\np.q.a := {1}'];
  assert.equal(run(setval, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":[1]}}'));
  assert.throws(() => run(
    ['package test\np.q[x] contains 1 if { x := "a" }\np.q.a := {2}'],
    'x := data.test.p',
  ), conflict);
});

test('overlaps: equal contributions agree, different ones conflict', () => {
  const eq = ['package test\np.q[x].r := 1 if { x := "a" }\np.q[y].r := 1 if { y := "a" }'];
  assert.equal(run(eq, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":{"r":1}}}'));
  const clash = ['package test\np.q[x].r := 1 if { x := "a" }\np.q[y].r := 2 if { y := "a" }'];
  assert.throws(() => run(clash, 'x := data.test.p'), conflict);
  const objEq = ['package test\np.q[x].r := 1 if { x := "a" }\np.q.a := {"r": 1}'];
  assert.equal(run(objEq, 'x := data.test.p'), bound('x := data.test.p', '{"q":{"a":{"r":1}}}'));
  const objClash = ['package test\np.q[x].r := 2 if { x := "a" }\np.q.a := {"r": 1}'];
  assert.throws(() => run(objClash, 'x := data.test.p'), conflict);
});

test('a ref rule and a complete or set rule at one node conflict at compile time', () => {
  const refAfter = ['package test\np.q := {"r": 1}\np.q[x].r := 2 if { x := "s" }'];
  assert.throws(
    () => run(refAfter, 'x := data.test.p'),
    (err) => err.code === 'rego_type_error'
      && err.message === 'conflicting rules data.test.p.q[x].r found',
  );
  const completeAfter = ['package test\np.q[x].r := 2 if { x := "s" }\np.q := {"r": 1}'];
  assert.throws(
    () => run(completeAfter, 'x := data.test.p'),
    (err) => err.code === 'rego_type_error' && err.message === 'conflicting rules data.test.p.q found',
  );
  const setMix = ['package test\np.q := {"r": 1}\np.q contains "a"'];
  assert.throws(
    () => run(setMix, 'x := data.test.p'),
    (err) => err.code === 'rego_type_error' && err.message === 'conflicting rules data.test.p.q found',
  );
});

test('branch queries: a clean branch reads, a conflicted branch raises, a missing key is empty', () => {
  const modules = ['package test\np.a := 1\np.b.c := 2\np.b.c := 3'];
  assert.equal(run(modules, 'x := data.test.p.a'), bound('x := data.test.p.a', '1'));
  assert.throws(
    () => run(modules, 'x := data.test.p.b'),
    (err) => err.code === 'eval_conflict_error'
      && err.message.startsWith('rule data.test.p.b.c produced conflicting values:'),
  );
  assert.equal(run(modules, 'x := data.test.p.z'), '[]');
  assert.throws(() => run(modules, 'x := data.test.p'), (err) => err.code === 'eval_conflict_error');
  assert.throws(() => run(modules, 'x := data.test.p[k]'), (err) => err.code === 'eval_conflict_error');
});

test('recursion through a ref rule is OPA’s evaluation-time error, named by the full head', () => {
  const self = ['package test\np.q := data.test.p.q'];
  assert.throws(
    () => run(self, 'x := data.test.p'),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.p.q is recursive: data.test.p.q -> data.test.p.q',
  );
  const mixed = ['package test\np[q].r := data.test.z if { q := "a" }\nz := data.test.p.a.r'];
  assert.throws(
    () => run(mixed, 'x := data.test.p'),
    (err) => err.code === 'rego_recursion_error'
      && err.message === 'rule data.test.p[q].r is recursive: data.test.p[q].r -> data.test.z -> data.test.p[q].r',
  );
});

test('keyword rule heads: every keyword names a rule when a ref follows it', () => {
  const heads = [
    ['if', 'p if { if.foo == 1 }\nif.foo := 1'],
    ['else', 'p if { else.foo == 1 }\nelse.foo := 1'],
    ['in', 'p if { in.foo == 1 }\nin.foo := 1'],
    ['default', 'p if { default.foo == 1 }\ndefault.foo := 1'],
    ['some', 'p if { some.foo == 1 }\nsome.foo := 1'],
    ['every', 'p if { every.foo == 1 }\nevery.foo := 1'],
    ['not', 'p if { not.foo == 1 }\nnot.foo := 1'],
    ['with', 'p if { with.foo == 1 }\nwith.foo := 1'],
    ['package', 'p if { package.foo == 1 }\npackage.foo := 1'],
    ['import', 'p if { import.foo == 1 }\nimport.foo := 1'],
    ['contains', 'p if { contains.foo == 1 }\ncontains.foo := 1'],
  ];
  for (const [name, body] of heads) {
    assert.equal(
      run([`package test\n${body}`], 'x := data.test.p'),
      bound('x := data.test.p', 'true'),
      `keyword head ${name}`,
    );
  }
  const scalars = [
    ['true', 'true.foo := 1\np if { true.foo == 1 }'],
    ['false', 'p if { false.foo == 1 }\nfalse.foo := 1'],
    ['null', 'null.foo := 1\np if { null.foo == 1 }'],
  ];
  for (const [name, body] of scalars) {
    assert.equal(
      run([`package test\n${body}`], 'x := data.test.p'),
      bound('x := data.test.p', 'true'),
      `scalar head ${name}`,
    );
  }
  assert.equal(
    run(['package test\np if { if[0] == 1 }\nif[0] := 1'], 'x := data.test.p'),
    bound('x := data.test.p', 'true'),
  );
  const afterContains = ['package test\np contains "a"\nin.foo contains "b"'];
  assert.equal(run(afterContains, 'x := data.test.in'), bound('x := data.test.in', '{"foo":["b"]}'));
});

test('a builtin’s failure in a ref head is set aside, strict it stops the query', () => {
  const modules = ['package test\np.q := 1 / 0'];
  assert.equal(run(modules, 'x := data.test.p'), bound('x := data.test.p', '{}'));
  const other = ['package test\np.q := 1 / 0\np.r := 2'];
  assert.equal(run(other, 'x := data.test.p'), bound('x := data.test.p', '{"r":2}'));
  assert.throws(
    () => run(modules, 'x := data.test.p', { strict: true }),
    (err) => err.code === 'eval_builtin_error',
  );
  const seg = ['package test\np[1 / 0].r := 1'];
  assert.equal(run(seg, 'x := data.test.p'), bound('x := data.test.p', '{}'));
});

test('ref rules across two modules merge into one document', () => {
  const modules = [
    'package test\np.q[x].r := 1 if { x := "a" }',
    'package test\np.q[y].r := 2 if { y := "b" }',
  ];
  assert.equal(
    run(modules, 'x := data.test.p'),
    bound('x := data.test.p', '{"q":{"a":{"r":1},"b":{"r":2}}}'),
  );
  const clash = [
    'package test\np.q[x].r := 1 if { x := "a" }',
    'package test\np.q[y].r := 2 if { y := "a" }',
  ];
  assert.throws(() => run(clash, 'x := data.test.p'), conflict);
});
