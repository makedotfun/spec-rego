// L022-some: `some x, y` declared locals and their scope (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bindings = (query, extra = {}) => JSON.parse(rego({ query, ...extra }))
  .map((row) => JSON.stringify(row.bindings ?? {}));

const fails = (query, code, message, extra = {}) => {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.equal(err.code, code);
    if (message !== undefined) assert.equal(err.message, message);
    return true;
  });
};

test('declaring one or several locals, then binding them', () => {
  assert.deepEqual(bindings('some x; x = 1'), ['{"x":1}']);
  assert.deepEqual(bindings('some x, y; x = 1; y = x + 1'), ['{"x":1,"y":2}']);
  assert.deepEqual(bindings('some x, y, z; [x, y, z] = [1, 2, 3]'), ['{"x":1,"y":2,"z":3}']);
  assert.deepEqual(bindings('some x; x = [10, 20][_]'), ['{"x":10}', '{"x":20}']);
  assert.deepEqual(bindings('some x; count([1, 2], x)'), ['{"x":2}']);
});

test('the declaration binds nothing by itself', () => {
  assert.deepEqual(bindings('some x; x = 1; x = 2'), []);
  fails('some x; not x == 1', 'rego_unsafe_var_error', 'var x is unsafe');
});

test('scope: a comprehension declares its own, apart from the outer name', () => {
  assert.deepEqual(bindings('x = 1; y = [x | some x; x = 2]'), ['{"x":1,"y":[2]}']);
  assert.deepEqual(bindings('some x; x = 1; y = [x | some x; x = 2]; x = 1'), ['{"x":1,"y":[2]}']);
  assert.deepEqual(bindings('every y in [1, 2] { some z; z = y }'), ['{}']);
});

test('in rules, the head sees the declared local', () => {
  const modules = ['package test\n\np := x if {\n\tsome x\n\tx = input.n + 1\n}\n'];
  assert.deepEqual(bindings('data.test.p = y', { modules, input: '{"n": 1}' }), ['{"y":2}']);
  const partial = ['package test\n\np contains x if {\n\tsome x\n\tx = [1, 2][_]\n}\n'];
  assert.deepEqual(bindings('data.test.p = y', { modules: partial }), ['{"y":[1,2]}']);
});

test('declaration errors are the locals stage\'s, letter for letter', () => {
  fails('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  fails('x = 1; some x; x = 2', 'rego_compile_error', 'var x referenced above');
  fails('x := 1; some x; x = 2', 'rego_compile_error', 'var x assigned above');
  fails('some x; x := 1', 'rego_compile_error', 'var x declared above');
  fails('some x', 'rego_compile_error', 'declared var x unused');
  fails('some x, y; x = 1', 'rego_compile_error', 'declared var y unused');
  const arg = ['package test\n\np(x) := 1 if {\n\tsome x\n\tx = 2\n}\n'];
  fails('data.test.p(0) = y', 'rego_compile_error', 'arg x redeclared', { modules: arg });
});

test('a declared wildcard is not an unused variable', () => {
  assert.deepEqual(bindings('some _; true'), ['{}']);
  assert.deepEqual(bindings('some _, y; y = 1'), ['{"y":1}']);
});

test('only variables may be declared', () => {
  for (const query of ['some 1', 'some "x"', 'some [x]', 'some x.y', 'some x == 1', 'some x,', 'some']) {
    fails(query, 'rego_parse_error');
  }
  fails('some x with input as 1; x = 1', 'rego_parse_error');
  fails('not some x', 'rego_parse_error');
});

test('when in follows, the terms are some-in patterns', () => {
  assert.deepEqual(bindings('some [a, b] in [[1, 2], [3]]'), ['{"a":1,"b":2}']);
  assert.deepEqual(bindings('some "foo", x in {"foo": 1, "bar": 2}'), ['{"x":1}']);
  assert.deepEqual(bindings('some {"a": a} in [{"a": 1}]'), ['{"a":1}']);
  fails('some x, y, z in [1]', 'rego_parse_error');
});

test('a query may declare input and data; a module may not', () => {
  assert.deepEqual(bindings('some input; input = 1'), ['{"input":1}']);
  assert.deepEqual(bindings('some data; data = 1'), ['{"data":1}']);
  assert.deepEqual(bindings('some input; input = [1, 2]; input[0] = x'), ['{"input":[1,2],"x":1}']);
  const shadow = ['package test\n\np := 1 if {\n\tsome input\n\tinput = 1\n}\n'];
  fails('data.test.p = y', 'rego_compile_error',
    'variables must not shadow input (use a different variable name)', { modules: shadow });
});
