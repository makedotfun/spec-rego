// L019-virtual-docs: virtual documents and variables in refs over the rule tree. Expected outcomes are
// OPA v1.23.0's; rows are compared as a set of bindings.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (arg) => JSON.parse(rego(arg)).map((row) => JSON.stringify(row.bindings ?? {})).sort();
const check = (arg, expected) => assert.deepEqual(bindings(arg), expected.map((row) => JSON.stringify(row)).sort());

const nested = ['package a.b\np := 1\nq := 2\n', 'package a.c\np := 3\n'];

test('a package is an object of its rules', () => {
  check({ modules: nested, query: 'data.a = v' }, [{ v: { b: { p: 1, q: 2 }, c: { p: 3 } } }]);
});

test('a variable ranges over nested packages', () => {
  check({ modules: nested, query: 'data.a[x] = v' }, [{ v: { p: 1, q: 2 }, x: 'b' }, { v: { p: 3 }, x: 'c' }]);
});

test('dynamic dispatch through a variable segment', () => {
  check({ modules: nested, query: 'data.a[x].p = v' }, [{ v: 1, x: 'b' }, { v: 3, x: 'c' }]);
});

test('two variable segments', () => {
  check(
    { modules: nested, query: 'data.a[x][y] = v' },
    [{ v: 1, x: 'b', y: 'p' }, { v: 2, x: 'b', y: 'q' }, { v: 3, x: 'c', y: 'p' }],
  );
});

test('a variable at the root', () => {
  check({ modules: ['package a.b\np := 1\n'], query: 'data[x].b.p = v' }, [{ v: 1, x: 'a' }]);
});

test('ref heads nest in the extent', () => {
  check(
    { modules: ['package a\np.q := 1\np.r.s := 2\n'], query: 'data.a.p[x] = v' },
    [{ v: 1, x: 'q' }, { v: { s: 2 }, x: 'r' }],
  );
});

test('an empty package is present as an empty object', () => {
  check(
    { modules: ['package a.b\np := 1 if { false }\n', 'package a.c\nq := 2\n'], query: 'data.a[x] = v' },
    [{ v: {}, x: 'b' }, { v: { q: 2 }, x: 'c' }],
  );
});

test('an undefined complete rule is absent, an empty partial set is present', () => {
  check(
    { modules: ['package a\np := 1 if { false }\nq contains 1 if { false }\nr := 2\n'], query: 'data.a[x] = v' },
    [{ v: [], x: 'q' }, { v: 2, x: 'r' }],
  );
});

test('a function is absent from the extent', () => {
  check({ modules: ['package a.b\nf(x) := x\np := 1\n'], query: 'data.a.b[x] = v' }, [{ v: 1, x: 'p' }]);
});

test('a variable over a partial object beside a nested rule', () => {
  check(
    { modules: ['package a\np[x] := x if { x := ["m", "n"][_] }\nq.r := 1\n'], query: 'data.a[x] = v' },
    [{ v: { m: 'm', n: 'n' }, x: 'p' }, { v: { r: 1 }, x: 'q' }],
  );
});

test('a comprehension over nested packages', () => {
  check(
    { modules: ['package a\np := [k | data.b[k]]\n', 'package b.c\nq := 1\n', 'package b.d\nq := 2\n'], query: 'data.a.p = v' },
    [{ v: ['c', 'd'] }],
  );
});

// Regression: a variable segment that reaches a partial object before any ground ref has run must still go
// through L010's evaluator (the desk refused PR #524 for two L010 cases the head passed). Materialising the
// document through the seed's reduced partial-object value kept the first value of a key, dropped child
// documents and let builtin errors escape.
const conflict = (arg) => assert.throws(
  () => rego(arg),
  (err) => err.code === 'eval_conflict_error' && err.message.includes('object keys must be unique'),
);

const conflicting = ['package test\np[k] := 1 if { k := "a" }\np[k] := 2 if { k := "a" }\n'];

test('a key conflict raises through a variable segment into a partial object', () => {
  conflict({ modules: conflicting, query: 'data.test.p[k] = v' });
});

test('a key conflict raises through a variable segment over the package', () => {
  conflict({ modules: conflicting, query: 'data.test[k] = v' });
});

test('a partial object merges its child document under a variable segment', () => {
  check(
    { modules: ['package test\np[k] := "x" if { k := "a" }\np.q := "y"\n'], query: 'data.test.p[k] = v' },
    [{ k: 'a', v: 'x' }, { k: 'q', v: 'y' }],
  );
});

test('a partial object key conflicting with its child document raises', () => {
  conflict({ modules: ['package test\np[k] := "x" if { k := "q" }\np.q := "y"\n'], query: 'data.test.p[k] = v' });
});

test('a ground key through a partial object still checks the child document', () => {
  conflict({
    modules: ['package test\np[k] := "x" if { k := "q" }\np.q.r := 1\n'],
    query: 'data.test.p.q[x] = v',
  });
});

test('a builtin error in a partial object value drops the pair, not the query', () => {
  check({ modules: ['package test\np[k] := 1 / 0 if { k := "a" }\n'], query: 'data.test.p[k] = v' }, []);
});

test('a partial object built from the base document reads under a variable segment', () => {
  check(
    {
      modules: ['package test\np[k] := v if { v := data.base[k] }\n'],
      data: '{"base": {"a": 1}}',
      query: 'data.test[x] = v',
    },
    [{ v: { a: 1 }, x: 'p' }],
  );
});

// Regression: the walk must be selective, as OPA's topdown evaluation is. Materialising the whole extent
// before walking it evaluated every sibling rule, so a conflict beside the dispatch target raised where OPA
// answers from the target alone (the desk refused PR #524 at a99f876ca424 as not_reproduced).
test('a conflicting sibling rule does not block dynamic dispatch', () => {
  check(
    {
      modules: ['package a.b\np := 1\nq := 1\nq := 2\n', 'package a.c\np := 2\n'],
      query: 'data.a[x].p = v',
    },
    [{ v: 1, x: 'b' }, { v: 2, x: 'c' }],
  );
});

test('a conflicting partial object beside the target does not block dispatch', () => {
  check(
    {
      modules: ['package a.b\np := 1\nq[k] := 1 if { k := "a" }\nq[k] := 2 if { k := "a" }\n', 'package a.c\np := 2\n'],
      query: 'data.a[x].p = v',
    },
    [{ v: 1, x: 'b' }, { v: 2, x: 'c' }],
  );
});

test('a ground key through a partial object stays insulated under a variable segment', () => {
  check(
    {
      modules: ['package a\np[k] := 1 if { k := "a" }\np[k] := 2 if { k := "a" }\np.q := 3\nr := 4\n'],
      query: 'data.a[x].q = v',
    },
    [{ v: 3, x: 'p' }],
  );
});

test('a strict builtin error in a sibling rule does not block dispatch', () => {
  check(
    {
      modules: ['package a.b\np := 1\nq := 1 / 0\n', 'package a.c\np := 2\n'],
      query: 'data.a[x].p = v',
      strict: true,
    },
    [{ v: 1, x: 'b' }, { v: 2, x: 'c' }],
  );
});

test('a wildcard segment ranges over nested packages', () => {
  check({ modules: nested, query: 'data.a[_].p = v' }, [{ v: 1 }, { v: 3 }]);
});

test('a computed prefix segment may take several values', () => {
  check(
    {
      modules: [
        'package a.b\np := 1\n',
        'package a.c\np := 2\n',
        'package d\nq[k] := k if { k := ["b", "c"][_] }\n',
      ],
      query: 'data.a[data.d.q[x]][y] = v',
    },
    [{ v: 1, x: 'b', y: 'p' }, { v: 2, x: 'c', y: 'p' }],
  );
});

test('a computed segment before a ref head keeps ground-prefix filtering', () => {
  check(
    {
      modules: ['package test\np.q.r := 1\np.s.r := 1\np.s.r := 2\n'],
      input: '{"k": "p"}',
      query: 'data.test[input.k].q[x] = v',
    },
    [{ v: 1, x: 'r' }],
  );
});

test('a base-only branch keeps store-path lookup', () => {
  check(
    {
      modules: ['package a.c\np := 1\n'],
      data: '{"a": {"b": [10, 20]}}',
      query: 'data.a[x]["0"] = v',
    },
    [{ v: 10, x: 'b' }],
  );
});

test('base keys merge at the node where the variable segment sits', () => {
  check(
    {
      modules: ['package a.b\np := 2\n'],
      data: '{"a": {"b": {"z": 1}}}',
      query: 'data.a.b[x] = v',
    },
    [{ v: 2, x: 'p' }, { v: 1, x: 'z' }],
  );
});

test('a default-only rule is present in dispatch and in the extent', () => {
  const modules = ['package a.b\ndefault p := 7\n', 'package a.c\np := 2\n'];
  check({ modules, query: 'data.a[x].p = v' }, [{ v: 7, x: 'b' }, { v: 2, x: 'c' }]);
  check({ modules, query: 'data.a[x] = v' }, [{ v: { p: 7 }, x: 'b' }, { v: { p: 2 }, x: 'c' }]);
});

// Regression: the base document must ride along under every node the walk descends to. Dropping it at a
// child package or a partial object lost base keys the seed's walk already answered, so a dispatch that
// only the base document can answer returned nothing (the desk refused PR #524 at e60f7d1f7d0f as
// not_reproduced).
test('base keys under a child package merge in dispatch and in the document', () => {
  const modules = ['package a.b\np := 2\n', 'package a.c\np := 3\n'];
  const data = '{"a": {"b": {"z": 1}}}';
  check({ modules, data, query: 'data.a[x][y] = v' }, [
    { v: 2, x: 'b', y: 'p' }, { v: 1, x: 'b', y: 'z' }, { v: 3, x: 'c', y: 'p' },
  ]);
  check({ modules, data, query: 'data.a[x].z = v' }, [{ v: 1, x: 'b' }]);
  check({ modules, data, query: 'data.a[x] = v' }, [
    { v: { p: 2, z: 1 }, x: 'b' }, { v: { p: 3 }, x: 'c' },
  ]);
});

test('base keys under an empty package stand beside its siblings', () => {
  const modules = ['package a.b\n', 'package a.c\nq := 2\n'];
  const data = '{"a": {"b": {"z": 1}}}';
  check({ modules, data, query: 'data.a[x] = v' }, [{ v: { z: 1 }, x: 'b' }, { v: { q: 2 }, x: 'c' }]);
  check({ modules, data, query: 'data.a[x].z = v' }, [{ v: 1, x: 'b' }]);
});

test('base keys beside a partial object merge under a variable segment', () => {
  const modules = ['package a.b\np[k] := "x" if { k := "a" }\n'];
  const data = '{"a": {"b": {"z": 9}}}';
  check({ modules, data, query: 'data.a[x].z = v' }, [{ v: 9, x: 'b' }]);
  check({ modules, data, query: 'data.a[x][y] = v' }, [
    { v: { a: 'x' }, x: 'b', y: 'p' }, { v: 9, x: 'b', y: 'z' },
  ]);
});

test('base keys beside a complete object value merge under a variable segment', () => {
  const modules = ['package a.b\np := {"a": 1}\n'];
  const data = '{"a": {"b": {"z": 9}}}';
  check({ modules, data, query: 'data.a[x][y] = v' }, [
    { v: { a: 1 }, x: 'b', y: 'p' }, { v: 9, x: 'b', y: 'z' },
  ]);
  check({ modules, data, query: 'data.a[x].z = v' }, [{ v: 9, x: 'b' }]);
});

test('base keys beside a function stand, and a conflicting sibling stays unevaluated', () => {
  check(
    {
      modules: ['package a.b\nf(x) := x\np := 1\n'],
      data: '{"a": {"b": {"z": 1}}}',
      query: 'data.a.b[x] = v',
    },
    [{ v: 1, x: 'p' }, { v: 1, x: 'z' }],
  );
  check(
    {
      modules: ['package a.b\np := 1\nq := 1\nq := 2\n', 'package a.c\np := 2\n'],
      data: '{"a": {"d": 5}}',
      query: 'data.a[x].p = v',
    },
    [{ v: 1, x: 'b' }, { v: 2, x: 'c' }],
  );
});
