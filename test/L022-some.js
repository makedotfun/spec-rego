// L022-some: `some x, y`: declared locals and their scope (DESIGN.md "Leaves"). Expected outcomes are
// OPA v1.23.0's. The declaration errors are the `locals` stage's (L012-assign) and the modules stage's; they are
// pinned here because this leaf's cases meet them beside the programs that compile.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const input = '{"a":[1,2],"o":{"p":1}}';
const run = (query, extra = {}) => rego({ query, input, ...extra });
const bindings = (query, extra = {}) => JSON.parse(run(query, extra)).map((row) => row.bindings ?? {});

function error(query, code, message, extra = {}) {
  assert.throws(() => run(query, extra), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  }, query);
}

test('a declaration binds nothing; a later unification binds the local', () => {
  assert.deepEqual(bindings('some x; x = 1'), [{ x: 1 }]);
  assert.deepEqual(bindings('some x, y; x = 1; y = 2'), [{ x: 1, y: 2 }]);
  assert.deepEqual(bindings('some x; x = input.a[_]'), [{ x: 1 }, { x: 2 }]);
  assert.deepEqual(bindings('some x, y; [x, y] = [[1, 2], [3, 4]][_]'), [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
  assert.deepEqual(bindings('some x; [x, x] = [1, 1]'), [{ x: 1 }]);
  assert.deepEqual(bindings('some x; [x, x] = [1, 2]'), []);
  assert.equal(
    run('some x; x = 1'),
    '[{"bindings":{"x":1},"expressions":[{"text":"some x","value":true},{"text":"x = 1","value":true}]}]',
  );
});

test('the declared local is apart from an outer variable of its name', () => {
  // In a comprehension the declaration shadows the captured variable; outside, it is untouched.
  assert.deepEqual(bindings('x := 1; y := [x | some x; x = 2]'), [{ x: 1, y: [2] }]);
  assert.deepEqual(bindings('x := 1; y := [z | z := x; some x; x = 2]'), [{ x: 1, y: [1] }]);
});

test('in a rule body: the head sees the local, and a rule name is shadowed', () => {
  const modules = ['package t\nq := 7\np := y if { some q; q = 1; y := q }\nr := y if { some y; y = [1, 2][_]; y > 1 }'];
  assert.deepEqual(bindings('data.t.p = x', { modules }), [{ x: 1 }]);
  assert.deepEqual(bindings('data.t.r = x', { modules }), [{ x: 2 }]);
  assert.deepEqual(bindings('data.t.q = x', { modules }), [{ x: 7 }]);
});

test('a wildcard declaration is its own variable, and unused is an error', () => {
  error('some _; true', 'rego_compile_error', 'declared var _ unused');
});

test('`some … in` is still the iteration literal, not a declaration', () => {
  assert.deepEqual(bindings('some x in input.a'), [{ x: 1 }, { x: 2 }]);
  assert.deepEqual(bindings('some k, v in input.a'), [{ k: 0, v: 1 }, { k: 1, v: 2 }]);
  // Patterns, not only variables, are handed to the some-in entry.
  assert.deepEqual(bindings('some {"p": x} in [input.o]; x == 1'), [{ x: 1 }]);
  assert.deepEqual(bindings('some "p", x in input.o'), [{ x: 1 }]);
  assert.deepEqual(bindings('some [a, b] in [[1, 2]]; a + b == 3'), [{ a: 1, b: 2 }]);
});

test('declaration errors', () => {
  error('some x; x := 1', 'rego_compile_error', 'var x declared above');
  error('x := 1; some x; x = 2', 'rego_compile_error', 'var x assigned above');
  error('some x; some x; x = 1', 'rego_compile_error', 'var x declared above');
  error('some x, x; x = 1', 'rego_compile_error', 'var x declared above');
  error('some x', 'rego_compile_error', 'declared var x unused');
  error('some x; y := 1', 'rego_compile_error', 'declared var x unused');
  error('x = 1; some x', 'rego_compile_error', 'var x referenced above');
  error('data.t.f(1) = x', 'rego_compile_error', 'arg x redeclared', {
    modules: ['package t\nf(x) := y if { some x; y := x }'],
  });
});

test('what does not parse', () => {
  for (const query of ['some', 'some 1', 'some x,', 'some x, in input.a', 'not some x']) {
    assert.throws(() => run(query), (err) => err.code === 'rego_parse_error', query);
  }
});
