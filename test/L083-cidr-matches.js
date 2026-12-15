// L083-cidr-matches: net.cidr_contains_matches. Expected outcomes are OPA v1.23.0's: a set of
// [key, key] pairs naming the contained elements, keys by operand shape (string, array index, set
// element, object key).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const viaInput = (expr, x, strict = true) => rego({
  query: `x := ${expr}`,
  input: JSON.stringify({ x }),
  strict,
});

test('strings answer the pair of strings, or the empty set', () => {
  assert.deepEqual(
    value('net.cidr_contains_matches("1.1.1.0/24", "1.1.1.1")'),
    [['1.1.1.0/24', '1.1.1.1']],
  );
  assert.deepEqual(value('net.cidr_contains_matches("1.1.1.0/24", "1.1.2.1")'), []);
  assert.deepEqual(
    value('net.cidr_contains_matches("10.0.0.0/8", "10.1.0.0/16")'),
    [['10.0.0.0/8', '10.1.0.0/16']],
  );
  // A broader subnet is not contained, even though its network address lies inside.
  assert.deepEqual(value('net.cidr_contains_matches("10.0.0.0/16", "10.0.0.0/8")'), []);
  // Host bits are masked off on both sides before the containment check.
  assert.deepEqual(
    value('net.cidr_contains_matches("10.1.2.3/24", "10.1.2.200")'),
    [['10.1.2.3/24', '10.1.2.200']],
  );
  assert.deepEqual(value('net.cidr_contains_matches("10.1.2.128/25", "10.1.2.3/24")'), []);
  assert.deepEqual(rows('net.cidr_contains_matches("10.0.0.0/8", "10.0.0.1", x)')[0].bindings, {
    x: [['10.0.0.0/8', '10.0.0.1']],
  });
});

test('arrays answer index pairs, tuples read by their first element', () => {
  assert.deepEqual(
    value('net.cidr_contains_matches(["1.1.2.0/24", "1.1.1.0/24"], ["1.1.1.1", "1.1.2.1"])'),
    [[0, 1], [1, 0]],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches([["1.1.2.0/24", 1], "1.1.1.0/24"], [["1.1.1.1", "a"], "1.1.2.1"])'),
    [[0, 1], [1, 0]],
  );
  assert.deepEqual(value('net.cidr_contains_matches([], ["10.0.0.1"])'), []);
  assert.deepEqual(value('net.cidr_contains_matches(["10.0.0.0/8"], [])'), []);
  assert.deepEqual(
    value('net.cidr_contains_matches(["10.0.0.0/8", "10.0.0.0/8"], ["10.0.0.1"])'),
    [[0, 0], [1, 0]],
  );
});

test('sets answer element pairs, objects answer key pairs', () => {
  assert.deepEqual(
    value('net.cidr_contains_matches({"1.1.1.0/24", "1.1.2.0/24"}, {"1.1.1.1", "1.1.2.1"})'),
    [['1.1.1.0/24', '1.1.1.1'], ['1.1.2.0/24', '1.1.2.1']],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches({["1.1.1.0/24", "bar"]}, {["1.1.1.1", "baz"]})'),
    [[['1.1.1.0/24', 'bar'], ['1.1.1.1', 'baz']]],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches({"k1": "1.1.1.1/24", "k2": ["1.1.1.2/24", 1]}, "1.1.1.128")'),
    [['k1', '1.1.1.128'], ['k2', '1.1.1.128']],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches("10.0.0.0/8", {"a": "10.0.0.1", "b": "192.168.0.1"})'),
    [['10.0.0.0/8', 'a']],
  );
  assert.deepEqual(value('net.cidr_contains_matches({}, {})'), []);
});

test('IPv6, mapped addresses, and the family boundary', () => {
  assert.deepEqual(
    value('net.cidr_contains_matches("2001:db8::/32", ["2001:db8:1::1", "2001:db9::1", "10.0.0.1"])'),
    [['2001:db8::/32', 0]],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches("2001:db8::/32", "2001:db8:1::/48")'),
    [['2001:db8::/32', '2001:db8:1::/48']],
  );
  assert.deepEqual(value('net.cidr_contains_matches("::/0", "10.0.0.1")'), []);
  assert.deepEqual(value('net.cidr_contains_matches("::/0", "10.0.0.0/8")'), []);
  assert.deepEqual(value('net.cidr_contains_matches("0.0.0.0/0", "::1")'), []);
  assert.deepEqual(
    value('net.cidr_contains_matches("0.0.0.0/0", "::ffff:10.0.0.1")'),
    [['0.0.0.0/0', '::ffff:10.0.0.1']],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches("::ffff:10.0.0.0/8", "10.1.2.3")'),
    [['::ffff:10.0.0.0/8', '10.1.2.3']],
  );
  assert.deepEqual(
    value('net.cidr_contains_matches("10.0.0.0/8", "::ffff:10.0.0.0/16")'),
    [['10.0.0.0/8', '::ffff:10.0.0.0/16']],
  );
});

test('a bare address in the first operand, or a malformed one anywhere, is the invalid-CIDR error', () => {
  for (const expr of [
    'net.cidr_contains_matches("10.1.2.3", ["10.1.2.3"])',
    'net.cidr_contains_matches(["10.0.0.0/33"], ["10.0.0.1"])',
    'net.cidr_contains_matches("10.0.0.0/8", "bad")',
    'net.cidr_contains_matches("10.0.0.0/8", ["010.0.0.1"])',
    'net.cidr_contains_matches([], ["bad"])',
    'net.cidr_contains_matches("fe80::/10", "fe80::1%eth0")',
  ]) {
    assert.throws(
      () => rego({ query: `x := ${expr}`, strict: true }),
      (err) => err.code === 'eval_builtin_error'
        && err.message.startsWith('net.cidr_contains_matches: invalid CIDR address: '),
      expr,
    );
    assert.equal(rego({ query: `x := ${expr}` }), '[]', expr);
  }
  assert.throws(
    () => rego({ query: 'x := net.cidr_contains_matches("10.1.2.3", "10.1.2.3")', strict: true }),
    (err) => err.message === 'net.cidr_contains_matches: invalid CIDR address: 10.1.2.3',
  );
});

test('an element that is no string or non-empty array is the element error', () => {
  for (const [expr, pos] of [
    ['net.cidr_contains_matches([["10.0.0.0/8"], []], "10.0.0.1")', 1],
    ['net.cidr_contains_matches([[1]], "10.0.0.1")', 1],
    ['net.cidr_contains_matches("10.0.0.0/8", ["10.0.0.1", []])', 2],
    ['net.cidr_contains_matches({"k": "10.0.0.0/8"}, {"k": [[]]})', 2],
  ]) {
    assert.throws(
      () => rego({ query: `x := ${expr}`, strict: true }),
      (err) => err.code === 'eval_builtin_error'
        && err.message === `net.cidr_contains_matches: operand ${pos}: `
          + 'element must be string or non-empty array',
      expr,
    );
  }
  // The same through a value the type checker cannot see into.
  assert.throws(
    () => viaInput('net.cidr_contains_matches(["10.0.0.0/8"], [input.x])', 1),
    (err) => err.message === 'net.cidr_contains_matches: operand 2: '
      + 'element must be string or non-empty array',
  );
});

test('an operand of another type is the operand type error; a static one is a compile error', () => {
  assert.throws(
    () => viaInput('net.cidr_contains_matches(input.x, "10.0.0.1")', 42),
    (err) => err.code === 'eval_type_error'
      && err.message === 'net.cidr_contains_matches: operand 1 must be one of '
        + '{string, array, object, set} but got number',
  );
  assert.throws(
    () => viaInput('net.cidr_contains_matches("10.0.0.0/8", input.x)', null),
    (err) => err.code === 'eval_type_error'
      && err.message === 'net.cidr_contains_matches: operand 2 must be one of '
        + '{string, array, object, set} but got null',
  );
  assert.equal(viaInput('net.cidr_contains_matches(input.x, "10.0.0.1")', 42, false), '[]');
  for (const query of [
    'x := net.cidr_contains_matches(42, "10.0.0.1")',
    'x := net.cidr_contains_matches("10.0.0.0/8")',
    'x := net.cidr_contains_matches("10.0.0.0/8", "10.0.0.1", 3)',
  ]) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
