// L023-in: membership `x in xs` and `k, v in xs` (DESIGN.md "Leaves", "The parser", "Evaluation"). Expected
// outcomes are OPA v1.23.0's; where the tree still differs, the case is left out and the difference is noted in
// docs/leaves/L023-in.md (L035's type errors, and the comma form after an `in` expression, which is the core
// parser's).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bindings = (query, extra = {}) => JSON.parse(run(query, extra))
  .map((row) => JSON.stringify(row.bindings ?? {}));
const values = (query, extra = {}) => JSON.parse(run(query, extra))
  .map((row) => row.expressions[0].value);

function error(query, code, message, extra = {}) {
  assert.throws(() => rego({ query, ...extra }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
    return true;
  });
}

test('member_2 over arrays, objects and sets: values, never an object key', () => {
  assert.deepEqual(values('1 in [1, 1]'), [true]);
  assert.deepEqual(values('1 in [2, 1]'), [true]);
  assert.deepEqual(values('1 in [2]'), [false]);
  assert.deepEqual(values('1 in {1, 2}'), [true]);
  assert.deepEqual(values('1 in {"a": 1}'), [true]);
  assert.deepEqual(values('1 in {"a": 1, "b": 1}'), [true]);
  assert.deepEqual(values('null in [null]'), [true]);
  assert.deepEqual(values('1 in [1] == true'), [false]);
  assert.deepEqual(values('1 in [true] == true'), [false]);
  assert.deepEqual(values('2 in [1, 2] != false'), [false]);
});

test('no collection is false, never an error, in either mode', () => {
  assert.deepEqual(values('1 in "foo"'), [false]);
  assert.deepEqual(values('"foo" in 1'), [false]);
  assert.deepEqual(values('1 in null'), [false]);
  assert.deepEqual(values('1 in set()'), [false]);
  assert.deepEqual(bindings('x := 1 in "foo"'), ['{"x":false}']);
  assert.deepEqual(bindings('x := 1 in "foo"', { strict: true }), ['{"x":false}']);
  assert.deepEqual(bindings('x := 1 in set()'), ['{"x":false}']);
});

test('a ground value that matches twice holds once', () => {
  assert.deepEqual(bindings('x := 1 in [1, 1]'), ['{"x":true}']);
  assert.deepEqual(bindings('x := [1, 2] in [[1, 2], [1, 2]]'), ['{"x":true}']);
  assert.deepEqual(bindings('x := {"a": 1} in [{"a": 1}, {"a": 1}]'), ['{"x":true}']);
  assert.deepEqual(bindings('x := {1, 2} in [{1, 2}]'), ['{"x":true}']);
});

test('as a term it takes the boolean value', () => {
  assert.deepEqual(bindings('x := 1 in [2]'), ['{"x":false}']);
  assert.deepEqual(bindings('x := 1 in [1] == true'), ['{"x":false}']);
  assert.deepEqual(bindings('x := [1, 1 in [2]]'), ['{"x":[1,false]}']);
  assert.deepEqual(bindings('x := {1, 1 in [2]}'), ['{"x":[false,1]}']);
  assert.deepEqual(bindings('x := [(1, 1 in [2])]'), ['{"x":[false]}']);
});

test('member_3 over arrays: the key is an index, read from its text', () => {
  assert.deepEqual(values('0, "a" in ["a", "b"]'), [true]);
  assert.deepEqual(values('1, "b" in ["a", "b"]'), [true]);
  assert.deepEqual(values('1, "a" in ["a", "b"]'), [false]);
  assert.deepEqual(values('1.0, "b" in ["a", "b"]'), [true]);
  assert.deepEqual(values('1.00, "b" in ["a", "b"]'), [true]);
  assert.deepEqual(values('-0, "a" in ["a", "b"]'), [true]);
  assert.deepEqual(values('1.5, "a" in ["a"]'), [false]);
  assert.deepEqual(values('0.5, "a" in ["a", "b"]'), [false]);
  assert.deepEqual(values('-1, "a" in ["a"]'), [false]);
  assert.deepEqual(values('100000000000000000000000000000, "a" in ["a"]'), [false]);
  assert.deepEqual(values('100000000000000000000000000000.0, "a" in ["a"]'), [false]);
});

test('member_3 over arrays: an exponent names no index, whatever its value', () => {
  assert.deepEqual(values('1e0, "b" in ["a", "b"]'), [false]);
  assert.deepEqual(values('1.0e0, "b" in ["a", "b"]'), [false]);
  assert.deepEqual(values('10e-1, "b" in ["a", "b"]'), [false]);
  assert.deepEqual(values('0e0, "a" in ["a", "b"]'), [false]);
  assert.deepEqual(bindings('x := 1e0; x, "b" in ["a", "b"]'), []);
  // 1.0 keeps its text in the result; the bindings helper would round-trip it to 1, so compare the raw string.
  assert.equal(
    run('x := 1.0; x, "b" in ["a", "b"]'),
    '[{"bindings":{"x":1.0},"expressions":[{"text":"x := 1.0","value":true},'
    + '{"text":"x, \\"b\\" in [\\"a\\", \\"b\\"]","value":true}]}]',
  );
  assert.deepEqual(bindings('x := 1e0 + 0; x, "b" in ["a", "b"]'), ['{"x":1}']);
});

test('member_3 over objects and sets: the key is read by value', () => {
  assert.deepEqual(values('"a", 1 in {"a": 1}'), [true]);
  assert.deepEqual(values('"b", 1 in {"a": 1, "b": 1}'), [true]);
  assert.deepEqual(values('"a", 2 in {"a": 1}'), [false]);
  assert.deepEqual(values('1, "a" in {1: "a"}'), [true]);
  assert.deepEqual(values('1e0, "a" in {1: "a"}'), [true]);
  assert.deepEqual(values('1, 1 in {1, 2}'), [true]);
  assert.deepEqual(values('1, 2 in {1, 2}'), [false]);
  assert.deepEqual(values('2, 2 in {1, 2}'), [true]);
  assert.deepEqual(values('1e0, 1e0 in {1, 2}'), [true]);
  assert.deepEqual(values('1, 1 in {1}'), [true]);
});

test('an open pattern matches per pair, then binds later', () => {
  assert.deepEqual(bindings('[y, 1] in [[1, 1], [2, 1]]; y = 2'), ['{"y":2}']);
  assert.deepEqual(bindings('[y, 1] in [[1, 1], [2, 1]]; y = 1'), ['{"y":1}']);
  assert.deepEqual(bindings('y := 1; [y, 1] in [[1, 1], [1, 1]]'), ['{"y":1}']);
  assert.deepEqual(bindings('[x, 1] in [[1, 1], [2, 1]]; x = 2'), ['{"x":2}']);
});

test('an argument that takes no value makes the whole expression undefined', () => {
  assert.deepEqual(bindings('x := data.missing in [1]'), []);
  assert.deepEqual(bindings('x := 1 in data.missing'), []);
  assert.deepEqual(bindings('x := input.missing in [1]'), []);
  assert.deepEqual(bindings('x := 1 in input.missing'), []);
  assert.deepEqual(bindings('x := [1, data.missing] in [[1, 2]]'), []);
  assert.deepEqual(bindings('data.missing in [1]'), []);
  assert.deepEqual(bindings('1 in data.missing'), []);
});

test('precedence: `in` binds looser than ==, and chains on the left', () => {
  assert.deepEqual(values('1, 2 in [2] in [false, true]'), [true]);
  assert.deepEqual(values('1, 2 in [3] in [false, true]'), [true]);
  assert.deepEqual(values('1, 2 in [2] in [true]'), [false]);
  assert.deepEqual(values('1 in [1] in [true] in [true]'), [true]);
  assert.deepEqual(bindings('x := {1, 2} in [{1, 2}] in [true]'), ['{"x":true}']);
});

test('the internal calls, with and without an output argument', () => {
  assert.deepEqual(bindings('internal.member_2(1, [1], x)'), ['{"x":true}']);
  assert.deepEqual(bindings('internal.member_2(1, [2], x)'), ['{"x":false}']);
  assert.deepEqual(bindings('internal.member_2(1, [2], false)'), ['{}']);
  assert.deepEqual(bindings('internal.member_2(1, [1], false)'), []);
  assert.deepEqual(bindings('internal.member_3("a", 1, {"a": 1}, x)'), ['{"x":true}']);
  assert.deepEqual(bindings('internal.member_3("a", 2, {"a": 1}, x)'), ['{"x":false}']);
  assert.deepEqual(bindings('internal.member_2(1, [1])'), ['{}']);
  assert.deepEqual(bindings('x := internal.member_2(1, [2])'), ['{"x":false}']);
  assert.deepEqual(bindings('x := internal.member_3(0, "a", ["a"])'), ['{"x":true}']);
  error('internal.member_2(1, [1], true, 2)', 'rego_type_error', 'internal.member_2: arity mismatch');
});

test('refs that enumerate give one boolean per value', () => {
  const data = '{"a": [[1], [2]]}';
  assert.deepEqual(bindings('x := 1 in data.a[_]', { data }), ['{"x":false}', '{"x":true}']);
  assert.deepEqual(values('1 in data.a[_]', { data }), [true]);
  assert.deepEqual(bindings('x := input.k in [[1], [2]]', { input: '{"k": [1]}' }), ['{"x":true}']);
  assert.deepEqual(bindings('x := input.k in [[1], [2]]; input.k = [2]', { input: '{"k": [2]}' }), ['{"x":true}']);
});

test('member as a rule value and in rule bodies', () => {
  const mod = (body) => ({ modules: [`package t\n${body}`] });
  assert.deepEqual(bindings('data.t.p = v', mod('p := 1 in [1]')), ['{"v":true}']);
  assert.deepEqual(bindings('data.t.p = v', mod('p := 1 in [2]')), ['{"v":false}']);
  assert.deepEqual(bindings('data.t.p = v', mod('p if { x in [1, 1]; x = 1 }')), ['{"v":true}']);
  assert.deepEqual(bindings('data.t.q = v', mod('q contains x if { x := 1; x in [1, 1] }')), ['{"v":[1]}']);
  assert.deepEqual(
    bindings('data.t.q = v', mod('q contains [x, y] if { x in [1, 1]; x = 1; y := 2 }')),
    ['{"v":[[1,2]]}'],
  );
  assert.deepEqual(
    bindings('data.t.p = v', mod('p := x if { x := [y, 1] in [[1, 1], [2, 1]]; y = 2 }')),
    ['{"v":true}'],
  );
  assert.deepEqual(
    bindings('data.t.p = v', mod('p if { [x, 1] in [[1, 1], [2, 1]]; x = 2 }')),
    ['{"v":true}'],
  );
});

test('one boolean per domain value conflicts a complete rule', () => {
  error(
    'data.t.p = v',
    'eval_conflict_error',
    'rule data.t.p produced conflicting values:\n  true at module-0.rego:2\n  false at module-0.rego:2',
    { modules: ['package t\np := x if { x := 1 in data.a[_] }'], data: '{"a": [[1], [2]]}' },
  );
});

test('an open variable is unsafe: plain `in` does not bind it', () => {
  error('x in [1, 1]', 'rego_unsafe_var_error', 'var x is unsafe');
  error(
    'data.t.p = v',
    'rego_unsafe_var_error',
    'var v is unsafe',
    { modules: ['package t\np contains [k, v] if { k, v in {"b": 2, "a": 1}; k = "a" }'] },
  );
});
