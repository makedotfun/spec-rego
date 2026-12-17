import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import examples from '../examples/L022-some.json' with { type: 'json' };

const bindings = (query, extra = {}) =>
  JSON.parse(rego({ query, ...extra })).map((row) => row.bindings ?? {});

for (const c of examples) {
  test(c.id, () => assert.deepEqual(bindings(c.query, c), c.expect.result));
}

test('multiple declarations feed assignment, unification and the head', () => {
  const modules = ['package t\np := [a,b,c] if { some a,b,c; a=2; b=3; sum := a+b; c=sum }'];
  assert.deepEqual(bindings('data.t.p = x', { modules }), [{ x: [2,3,5] }]);
});

test('same-package rule and import are shadowed', () => {
  for (const outer of ['k := 9', 'import data.other as k']) {
    const modules = [`package t\n${outer}\np := k if { some k; k == input[k] }`];
    assert.deepEqual(bindings('data.t.p = x', { modules, input: '{"a":"a","b":"c"}' }), [{ x: 'a' }]);
  }
});

test('nested declaration shadows outer binding and preserves all solutions', () => {
  assert.deepEqual(bindings('i := 8; xs := [i | some i; i == input[i]]', { input: '[0,2,2]' }),
    [{ i: 8, xs: [0,2] }]);
});

test('query index, earlier constraints, missing domains and inequality', () => {
  const opt = { input: '[0,2,2]' };
  assert.deepEqual(bindings('some i; i == input[i]', opt), [{ i: 0 }, { i: 2 }]);
  assert.deepEqual(bindings('some i; i = 1; i == input[i]', opt), []);
  assert.deepEqual(bindings('some i; i == input[i]'), []);
  assert.deepEqual(bindings('some i; i != input[i]', opt), [{ i: 1 }]);
});

test('declaration errors remain with the compiler', () => {
  for (const [query, message] of [
    ['data.q[x]; some x', 'var x referenced above'],
    ['some x; some x; x=1', 'var x declared above'],
    ['some x; x := 1', 'var x declared above'],
  ]) assert.throws(() => rego({ query }), { code: 'rego_compile_error', message });
});

test('declarations require variables, variable membership remains available', () => {
  for (const query of ['some (x)', 'some a.b', 'some a, 2', 'some x,']) {
    assert.throws(() => rego({ query }), { code: 'rego_parse_error' });
  }
  assert.deepEqual(bindings('some a,b in [2]'), [{ a: 0, b: 2 }]);
});

test('root spellings are locals when used, unused declarations fail', () => {
  for (const name of ['input', 'data']) {
    const body = `some ${name}; ${name} = 7`;
    assert.deepEqual(bindings(body, { input: '3' }), [{ [name]: 7 }]);
    const modules = [`package t\np := ${name} if { ${body} }`];
    assert.deepEqual(bindings('data.t.p=x', { modules }), [{ x: 7 }]);
    assert.throws(() => rego({ query: `some ${name}` }), {
      code: 'rego_compile_error', message: `declared var ${name} unused`,
    });
  }
});

test('nested ref keys and nested expressions enumerate once', () => {
  const opts = { input: '[1,0,2]' };
  assert.deepEqual(bindings('some i; i == input[input[i]]', opts), [{ i: 0 }, { i: 1 }, { i: 2 }]);
  assert.deepEqual(bindings('some i; i == input[i]+1', opts), [{ i: 1 }]);
  assert.deepEqual(bindings('some i; i == i+input[i]', opts), [{ i: 1 }]);
  assert.deepEqual(bindings('some i; [i] == [input[i]]', opts), [{ i: 2 }]);
  assert.deepEqual(bindings('some i; ok := i == input[i]; ok', opts), [{ i: 2, ok: true }]);
});

test('comparison direction, multi-key heads and with overrides', () => {
  const input = '[[0,1],[1,0]]';
  const modules = ['package t\np contains [i,j] if { some i,j; i == input[i][j] }'];
  assert.deepEqual(bindings('data.t.p=x', { modules, input }), [{ x: [[0,0],[1,0]] }]);
  assert.deepEqual(bindings('some i; i < input[i]', { input: '[1,0,2]' }), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i == input[i] with input as [1,1]'), [{ i: 1 }]);
});

test('set and object comprehensions preserve outer variables', () => {
  assert.deepEqual(bindings('x:=9; ys:={x | some x; x=1}; zs:={x:x | some x; x=2}'),
    [{ x: 9, ys: [1], zs: { 2: 2 } }]);
});

const swaps = '[1,0]';
const cycle = 'i == input[j]; j == input[i]';

test('v3 cross indexes bind both locals, including separate declarations', () => {
  for (const declaration of ['some i,j', 'some i; some j']) {
    const query = `${declaration}; ${cycle}`;
    assert.deepEqual(bindings(query, { input: swaps }), [{ i: 0, j: 1 }, { i: 1, j: 0 }]);
    assert.deepEqual(bindings(query, { input: '[1,2,0]' }), []);
    assert.deepEqual(bindings(query, { input: '[]' }), []);
  }
  assert.deepEqual(bindings(`some i,j; i=0; ${cycle}`, { input: swaps }), [{ i: 0, j: 1 }]);
  assert.throws(() => rego({ query: 'some i,j; i == input[j]', input: swaps }),
    { code: 'rego_unsafe_var_error' });
});

test('v3 three locals close a cycle and preserve all solutions', () => {
  const query = 'some i,j,k; i == input[j]; j == input[k]; k == input[i]';
  assert.deepEqual(bindings(query, { input: '[1,2,0]' }),
    [{ i: 0, j: 2, k: 1 }, { i: 1, j: 0, k: 2 }, { i: 2, j: 1, k: 0 }]);
  assert.deepEqual(bindings(query, { input: swaps }), []);
});

test('v3 cross indexes in a rule head, else branch and function', () => {
  const body = `some i,j; ${cycle}; i=0`;
  for (const rule of [
    `p := [i,j] if { ${body} }`,
    `p := 99 if { false } else := [i,j] if { ${body} }`,
    'f(a) := [i,j] if { some i,j; i == a[j]; j == a[i]; i=0 }\np := f(input)',
  ]) {
    const modules = [`package t\n${rule}`];
    assert.deepEqual(bindings('data.t.p=x', { modules, input: swaps }), [{ x: [0,1] }]);
  }
  const modules = [`package t\np contains [i,j] if { some i,j; ${cycle} }`];
  assert.deepEqual(bindings('data.t.p=x', { modules, input: swaps }), [{ x: [[0,1],[1,0]] }]);
});

test('v3 arithmetic keys evaluate the expression against each candidate', () => {
  for (const key of ['i+0', '0+i', '(i-0)*1']) {
    assert.deepEqual(bindings(`some i; i == input[${key}]`, { input: '[2,1,0]' }), [{ i: 1 }]);
  }
  assert.deepEqual(bindings('some i; i == input[i+1]', { input: '[0,0,0]' }), [{ i: 0 }]);
  assert.deepEqual(bindings('some i; i == input[i+0]', { input: '{"a":"a"}' }), []);
  assert.deepEqual(bindings('some i; i == input[i+0]', { input: swaps }), []);
  assert.throws(() => rego({ query: 'some i; i == input[i+unknown]', input: swaps }),
    { code: 'rego_unsafe_var_error' });
});

test('v3 every has a fresh existential search per element and leaks no y', () => {
  const query = 'every x in [1,2] { some y; y == input[y]; x > 0 }';
  assert.deepEqual(JSON.parse(rego({ query, input: '[0,2,2]' })),
    [{ expressions: [{ text: query, value: true }] }]);
  assert.deepEqual(bindings(query, { input: swaps }), []);
  assert.deepEqual(bindings('every x in [0,2] { some y; y == input[y]; x == y }',
    { input: '[0,2,2]' }), [{}]);
  assert.deepEqual(bindings('every x in [0,1] { some y; y == input[y]; x == y }',
    { input: '[0,2,2]' }), []);
});

test('v3 keyed membership preserves object keys and array indexes', () => {
  const query = 'some k, v in input; v == "b"';
  assert.deepEqual(bindings(query, { input: '{"a":"x","b":"b"}' }), [{ k: 'b', v: 'b' }]);
  assert.deepEqual(bindings(query, { input: '["x","b"]' }), [{ k: 1, v: 'b' }]);
  assert.deepEqual(bindings(query, { input: '{}' }), []);
  assert.deepEqual(bindings('some k,v in input', { input: '{"a":false,"b":null}' }),
    [{ k: 'a', v: false }, { k: 'b', v: null }]);
  assert.deepEqual(bindings('some k,v in input', { input: 'null' }), []);
});
