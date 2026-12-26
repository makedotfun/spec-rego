// L020-base-virtual: every expected answer here is OPA v1.23.0's own (`opa eval`).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (modules, data, query) => rego({ modules, data: JSON.stringify(data), query });

function answers(modules, data, query) {
  return JSON.parse(run(modules, data, query)).map(({ bindings, expressions }) => bindings ?? expressions[0].value);
}

const app = ['package a.b\n\np := 1\n'];
const mixed = { a: { b: { q: 7 }, c: 3 }, z: 0 };

const same = [
  ['the whole document', app, mixed, 'data = x', [{ x: { a: { b: { p: 1, q: 7 }, c: 3 }, z: 0 } }]],
  ['one level down', app, mixed, 'data.a = x', [{ x: { b: { p: 1, q: 7 }, c: 3 } }]],
  ['keys of both documents', app, mixed, 'data.a.b[k] = x', [{ k: 'p', x: 1 }, { k: 'q', x: 7 }]],
  ['values below a variable', app, mixed, 'data.a[k] = x', [{ k: 'b', x: { p: 1, q: 7 } }, { k: 'c', x: 3 }]],
  ['a rule below a variable', app, mixed, 'data.a[k].p = x', [{ k: 'b', x: 1 }]],
  ['a key bound before', app, mixed, 'k = "p"; data.a.b[k] = x', [{ k: 'p', x: 1 }]],
  ['a value that no key has', app, mixed, 'data.a.b[k] = 2', []],
  ['a package with no rules', ['package a.b\n'], { a: { c: 1 } }, 'data = x', [{ x: { a: { b: {}, c: 1 } } }]],
  ['a rule that does not hold', ['package a.b\n\np := 1 if false\n'], { a: { b: { q: 7 } } }, 'data = x',
    [{ x: { a: { b: { q: 7 } } } }]],
  ['a function is no document', ['package a.b\n\nf(x) := x\n'], { a: { b: { q: 7 } } }, 'data.a.b[k] = x',
    [{ k: 'q', x: 7 }]],
  ['the base document stands above an empty package', ['package a.b\n'], { a: 3 }, 'data = x', [{ x: { a: 3 } }]],
  ['rules under an object rule', ['package a\n\np.q.r := 1\n\np.q[s] := 2 if s := "s"\n'], { a: { p: { t: 3 } } },
    'data.a.p = x', [{ x: { q: { r: 1, s: 2 }, t: 3 } }]],
  ['system is not shown', app, { system: { k: 1 } }, 'data = x', [{ x: { a: { b: { p: 1 } } } }]],
  ['system is there when named', app, { system: { k: 1 } }, 'data.system.k = x', [{ x: 1 }]],
];

for (const [name, modules, data, query, expected] of same) {
  test(name, () => assert.deepEqual(answers(modules, data, query), expected));
}

const refused = [
  ['a rule under a base array', ['package a.b\n\ne := 1\n'], { a: { b: [1] } }, 'data = x', 'a/b/e'],
  ['a function over base data', ['package a.b\n\nf(x) := x\n'], { a: { b: { f: 1 } } }, 'data = x', 'a/b/f'],
  ['before a rule that is recursive', ['package a\n\np := p\n'], { a: { p: 1 } }, 'data = x', 'a/p'],
];

for (const [name, modules, data, query, path] of refused) {
  test(`conflict: ${name}`, () => assert.throws(() => run(modules, data, query), {
    code: 'rego_compile_error',
    message: `conflicting rule for data path ${path} found`,
  }));
}

test('a late compile error still stands when the data is clear', () => {
  assert.throws(() => run(['package a\n\np := p\n'], {}, 'data = x'), { code: 'rego_recursion_error' });
});
