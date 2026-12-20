// L045-min-max: max, min over arrays and sets (DESIGN.md "Leaves"). Expected outcomes are OPA
// v1.23.0's: the greatest / least element under OPA's total order (null < boolean < number <
// string < array < object < set); an empty array or set is undefined, strict or not; any other
// operand is the eval_type_error below (fatal only under strict builtin errors).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => JSON.parse(rego({ modules: [], query, ...opts }));
const bindings = (query, opts) => run(query, opts)[0].bindings;

test('max and min of arrays and sets', () => {
  assert.deepEqual(bindings('max([1, 2, 3, 4]) = x'), { x: 4 });
  assert.deepEqual(bindings('min([3, 2, 1, 4, 6, -7, 10]) = x'), { x: -7 });
  assert.deepEqual(bindings('max({1, 2, 3, 4}) = x'), { x: 4 });
  assert.deepEqual(bindings('min({1, 2, 3, 4}) = x'), { x: 1 });
  assert.deepEqual(bindings('min([1, 2, 1, 3, 4]) = x'), { x: 1 });
  assert.deepEqual(bindings('max(["a"]) = x'), { x: 'a' });
  // The output-argument form matches the result against its second argument.
  assert.deepEqual(bindings('max([3, 1], x)'), { x: 3 });
  assert.deepEqual(run('max([3, 1], 1)'), []);
  // A false extreme is a defined value when it is captured or matched.
  assert.deepEqual(bindings('min([false, true]) = x'), { x: false });
});

test('mixed types follow the total order', () => {
  const all = '[null, false, true, 1, "a", [9], {"a": 1}, {1}]';
  assert.deepEqual(bindings(`min(${all}) = x`), { x: null });
  // A set sorts after an object, so {1} (written [1] in JSON) is the maximum.
  assert.deepEqual(bindings(`max(${all}) = x`), { x: [1] });
  assert.deepEqual(bindings('max([1, "a", true, null]) = x'), { x: 'a' });
  assert.deepEqual(bindings('min([1, "a", true, null]) = x'), { x: null });
  // Nested values compare element by element, then by length; objects by sorted pairs.
  assert.deepEqual(bindings('max([[1, 9], [2], [1]]) = x'), { x: [2] });
  assert.deepEqual(bindings('min([[1, 9], [2], [1]]) = x'), { x: [1] });
  assert.deepEqual(bindings('max([{"a": 1}, {"a": 2}]) = x'), { x: { a: 2 } });
  // Numbers compare exactly, past double precision; strings by code point.
  const big = rego({ modules: [], query: 'max([9007199254740992, 9007199254740993]) = x' });
  assert.ok(big.includes('"x":9007199254740993'));
  const hi = String.fromCodePoint(0x10000); // sorts after U+E000 by code point, before it by UTF-16 unit
  const lo = String.fromCodePoint(0xe000);
  assert.deepEqual(bindings(`max(["${hi}", "${lo}"]) = x`), { x: hi });
  assert.deepEqual(bindings(`min(["${hi}", "${lo}"]) = x`), { x: lo });
});

test('of equal extremes the first in the array stands, spelling included', () => {
  assert.ok(rego({ modules: [], query: 'max([1.0, 1]) = x' }).includes('"x":1.0'));
  assert.ok(rego({ modules: [], query: 'max([1, 1.0]) = x' }).includes('"x":1}'));
  assert.ok(rego({ modules: [], query: 'min([1.0, 1]) = x' }).includes('"x":1.0'));
});

test('an empty array or set is undefined, strict or not', () => {
  for (const query of ['max([]) = x', 'min([]) = x', 'max(set()) = x', 'min(set()) = x']) {
    assert.deepEqual(run(query), [], query);
    assert.deepEqual(run(query, { strict: true }), [], query);
  }
  // Undefined propagates out of a literal holding the call.
  assert.deepEqual(run('x := [max([])]'), []);
  assert.deepEqual(run('x := {"a": min([])}'), []);
});

test('a wrong operand type', () => {
  // Through input, so the type checker cannot refuse the call before it runs.
  const wrong = [
    ['{"v": null}', 'null'],
    ['{"v": true}', 'boolean'],
    ['{"v": 5}', 'number'],
    ['{"v": "s"}', 'string'],
    ['{"v": {"a": 1}}', 'object'],
  ];
  for (const name of ['max', 'min']) {
    for (const [input, type] of wrong) {
      // Not strict: the call is undefined, so the query has no row.
      assert.deepEqual(run(`${name}(input.v) = x`, { input }), []);
      // Strict: OPA's eval_type_error, letter for letter.
      assert.throws(() => run(`${name}(input.v) = x`, { input, strict: true }), (err) => {
        assert.equal(err.code, 'eval_type_error');
        assert.equal(err.message, `${name}: operand 1 must be one of {array, set} but got ${type}`);
        return true;
      });
    }
  }
});
