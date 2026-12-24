// L022-some: `some x, y`, declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const rule = (body, input) => bindings('data.test.p = x', {
  modules: [`package test\n\np := x if {\n${body}\n}\n`],
  ...(input === undefined ? {} : { input }),
});

test('a declared local bound by a ref that indexes by it', () => {
  assert.deepEqual(rule('\tsome x\n\tx == input.foos[x]', '{"foos":[2,1,0]}'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; x == input.xs[x]', { input: '{"xs":[0,1,2]}' }),
    ['{"x":0}', '{"x":1}', '{"x":2}']);
  assert.deepEqual(rule('\tsome x\n\tx == input.o[x]', '{"o":{"a":"b","b":"b"}}'), ['{"x":"b"}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: ['package test\n\ns := {7}\n\np := x if {\n\tsome x\n\tx == s[x]\n}\n'],
  }), ['{"x":7}']);
});

test('several declared locals, and a chain through each other\'s refs', () => {
  assert.deepEqual(bindings('some a, b; a == input.xs[a]; b == input.ys[b]',
    { input: '{"xs":[2,1,0],"ys":[0,2,1]}' }), ['{"a":1,"b":0}']);
  assert.deepEqual(bindings('some a, b; a == input.xs[b]; b == input.ys[a]',
    { input: '{"xs":[10,0,9],"ys":[1,10,2]}' }), ['{"a":0,"b":1}']);
  const modules = ['package test\n\np := [a, b] if {\n\tsome a, b\n\ta == input.xs[b]\n\tb == input.ys[a]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules, input: '{"xs":[10,0,9],"ys":[1,10,2]}' }),
    ['{"x":[0,1]}']);
});

test('the dynamic term wherever it stands in a literal', () => {
  assert.deepEqual(rule('\tsome x\n\t[x, 1] == [1, input.xs[x]]', '{"xs":[2,1,0]}'), ['{"x":1}']);
  assert.deepEqual(rule('\tsome x\n\tx == count(input.xs[x])', '{"xs":[[1],[1],[]]}'), ['{"x":1}']);
  assert.deepEqual(bindings('some x; y := x + input.xs[x]; y == 21', { input: '{"xs":[10,20,30]}' }),
    ['{"x":1,"y":21}']);
  assert.deepEqual(bindings('some x; x in input.xs[x]', { input: '{"xs":[[9],[1],[]]}' }), ['{"x":1}']);
  assert.deepEqual(rule('\tsome x\n\tx < input.xs[x]', '{"xs":[2,1,0]}'), ['{"x":0}']);
});

test('scope: shadowing, comprehensions and every', () => {
  const shadow = ['package test\n\nx := 99\n\np := x if {\n\tsome x\n\tx == input.xs[x]\n}\n'];
  assert.deepEqual(bindings('data.test.p = x', { modules: shadow, input: '{"xs":[2,1,0]}' }), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: ['package test\n\np := ys if {\n\tys := [x | some x; x == input.xs[x]]\n}\n'],
    input: '{"xs":[2,1,0]}',
  }), ['{"x":[1]}']);
  assert.deepEqual(bindings('some x; every v in input.xs[x] { v == x }',
    { input: '{"xs":[[9],[1],[5]]}' }), ['{"x":1}']);
});

test('some opens some … in, with patterns', () => {
  assert.deepEqual(bindings('some {"a": x} in input.xs', { input: '{"xs":[{"a":1},{"b":2}]}' }), ['{"x":1}']);
  assert.deepEqual(bindings('some "a", x in {"a": 1, "b": 2}'), ['{"x":1}']);
  assert.deepEqual(bindings('data.test.p = x', {
    modules: ['package test\n\np if {\n\tsome numbers.range(1, 1) in [[1]]\n}\n'],
  }), ['{"x":true}']);
});

test('declaration and safety errors stand', () => {
  const fails = (query, extra, code, message) => assert.throws(
    () => rego({ query, ...extra }),
    (err) => err.code === code && err.message === message,
  );
  fails('data.test.p = x', { modules: ['package test\n\np if {\n\tsome x\n\tx := 1\n\tx == 1\n}\n'] },
    'rego_compile_error', 'var x declared above');
  fails('data.test.p = x', { modules: ['package test\n\np if {\n\tsome x\n\tsome x\n\tx == 1\n}\n'] },
    'rego_compile_error', 'var x declared above');
  fails('data.test.p = x', { modules: ['package test\n\np if {\n\tsome x\n\ttrue\n}\n'] },
    'rego_compile_error', 'declared var x unused');
  fails('some x; x == 1', {}, 'rego_unsafe_var_error', 'var x is unsafe');
  fails('some x; not x == input.xs[x]', { input: '{"xs":[0]}' },
    'rego_unsafe_var_error', 'var x is unsafe');
  fails('some 1', {}, 'rego_parse_error', 'expected variable after "some"');
});
