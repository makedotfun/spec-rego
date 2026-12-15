// L053-object-subset: object.subset(super, sub) is true when sub is a subset of super and
// undefined otherwise (never false); objects recurse, sets and array/set test membership,
// arrays test contiguous appearance, scalars compare by exact value.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (q, opts = {}) => JSON.parse(rego({ query: q, ...opts })).map((r) => r.bindings.x);
const subset = (sup, sub, opts) => run(`x = object.subset(${sup}, ${sub})`, opts);
const yes = (sup, sub, opts) => assert.deepEqual(subset(sup, sub, opts), [true], `${sup} >= ${sub}`);
const no = (sup, sub, opts) => assert.deepEqual(subset(sup, sub, opts), [], `${sup} !>= ${sub}`);

test('objects recurse key by key', () => {
  yes('{}', '{}');
  yes('{"a": 5, "b": 7, "c": 15}', '{"a": 5}');
  yes('{"a": 5, "b": 7}', '{"a": 5, "b": 7}');
  yes('{"a": 5}', '{}');
  no('{"a": 5}', '{"a": 5, "b": 7}');
  no('{"a": 5, "b": 7}', '{"a": 5, "b": 10}');
  no('{}', '{"a": 1}');
  yes('{"n": {"x": 10, "y": 15, "z": 20}, "a": 5}', '{"n": {"x": 10, "y": 15}}');
  no('{"n": {"x": 10, "y": 15}}', '{"n": {"x": 10, "z": 20}}');
  no('{"n": {"x": 10}}', '{"n": {"x": 11}}');
  yes('{"n": {"s": {1, 2, 3, 4}, "r": [6, 7, 8, 9]}}', '{"n": {"s": {4, 1}, "r": [6, 7]}}');
  yes('{"a": [1, 2, 3]}', '{"a": {3, 1}}');
  no('{"a": {1, 2, 3}}', '{"a": [1, 2]}');
  no('{"a": {"b": 1}}', '{"a": [1]}');
  no('{"a": [1]}', '{"a": {"b": 1}}');
  no('{"a": 1}', '{"a": {}}');
  no('{"a": {}}', '{"a": 1}');
  yes('{"a": {}}', '{"a": {}}');
});

test('scalar values compare by exact equality', () => {
  yes('{"a": 1, "b": "s", "c": true, "d": null, "e": false}', '{"a": 1.0, "b": "s", "c": true, "d": null, "e": false}');
  yes('{"a": 100}', '{"a": 1e2}');
  yes('{"a": 0}', '{"a": -0}');
  no('{"a": 9007199254740993}', '{"a": 9007199254740992}');
  yes('{"a": 123456789012345678901234567890}', '{"a": 123456789012345678901234567890.0}');
  no('{"a": 1}', '{"a": "1"}');
  no('{"a": true}', '{"a": 1}');
  no('{"a": null}', '{"a": false}');
  no('{"a": "s"}', '{"a": "t"}');
  yes('input', '{"a": 1.50}', { input: '{"a": 1.5, "b": 2}' });
  no('input', '{"a": 9007199254740993}', { input: '{"a": 9007199254740992}' });
});

test('keys match by value, composite keys included', () => {
  yes('{1: {"x": 1, "y": 2}, 2: 3}', '{1.0: {"x": 1}}');
  yes('{[1, 2]: {"a": 1, "b": 2}}', '{[1.0, 2]: {"a": 1}}');
  yes('{{1, 2}: {"a": 1, "b": 2}}', '{{2, 1}: {"b": 2}}');
  yes('{{"k": 1, "j": 2}: 5}', '{{"j": 2, "k": 1}: 5}');
  no('{[1, 2]: 5}', '{[2, 1]: 5}');
  no('{"a": 1}', '{1: 1}');
});

test('sets test membership without recursing', () => {
  yes('set()', 'set()');
  yes('{1, 2, 3}', 'set()');
  yes('{1, 2, 3}', '{3, 2}');
  yes('{1, 2, 3}', '{1.0, 3e0}');
  no('{1, 2, 3}', '{2, 4}');
  no('set()', '{1}');
  yes('{1, 2, 3, {"a", "b", "c"}}', '{3, 2, {"a", "b", "c"}}');
  no('{1, 2, 3, {"a", "b", "c"}}', '{3, 2, {"a", "b"}}');
  yes('{{"a": 1, "b": 2}, 1}', '{{"b": 2, "a": 1}}');
  no('{{"a": 1, "b": 2}}', '{{"a": 1}}');
  no('{[1, 2, 3]}', '{[1, 2]}');
});

test('arrays test contiguous appearance without recursing', () => {
  yes('[]', '[]');
  yes('[1, 2, 3]', '[]');
  yes('[1, 2, 3, 4, 5, 6]', '[3, 4, 5]');
  yes('[1, 2, 3, 4, 5, 6]', '[1, 2, 3]');
  yes('[1, 2, 3, 4, 5, 6]', '[4, 5, 6]');
  yes('[1, 2, 3]', '[1.0, 2, 3e0]');
  no('[1, 2, 3, 4, 5, 6]', '[1, 3, 5]');
  no('[1, 2, 3, 4, 5, 6]', '[5, 4]');
  no('[1, 2, 3]', '[1, 2, 3, 4]');
  no('[]', '[1]');
  yes('[1, 1, 2]', '[1, 1]');
  no('[1, 2, 1]', '[1, 1]');
  yes('[1, 1, 1, 2]', '[1, 1, 2]');
  yes('[1, 2, 1, 2, 3]', '[1, 2, 3]');
  no('[1, 2, 1, 2]', '[1, 2, 3]');
  yes('[{"a": 1, "b": 2}, 3]', '[{"b": 2, "a": 1}]');
  no('[{"a": 1, "b": 2}]', '[{"a": 1}]');
  no('[[1, 2, 3]]', '[[1, 2]]');
  no('[{1, 2, 3}]', '[{1, 2}]');
});

test('an array super with a set sub tests membership', () => {
  yes('[1, 2, 3, 4, 5, 6]', '{4, 3, 2}');
  yes('[1, 2, 3]', 'set()');
  yes('[]', 'set()');
  yes('[1, 1, 2]', '{1, 2}');
  yes('[1, 2, 3]', '{1.0, 3}');
  no('[1, 2, 3, 4, 5, 6]', '{9, 8, 7}');
  no('[]', '{1}');
  yes('[{"a": 1, "b": 2}, 3]', '{{"a": 1, "b": 2}}');
  no('[{"a": 1, "b": 2}]', '{{"a": 1}}');
});

test('not a subset is undefined, never false', () => {
  assert.deepEqual(run('x = object.subset({"a": 1}, {"a": 2})'), []);
  assert.deepEqual(run('x = object.subset({"a": 1}, {"a": 2}) == false'), []);
  assert.deepEqual(run('object.subset({"a": 1}, {"a": 1}); x = 1'), [1]);
  assert.deepEqual(run('not object.subset({"a": 1}, {"a": 2}); x = 1'), [1]);
  assert.deepEqual(run('object.subset({"a": 1, "b": 2}, {"a": 1}, x)'), [true]);
  assert.deepEqual(run('object.subset({"a": 1}, {"a": 2}, x)'), []);
});

test('invalid pairings are undefined, and strict type errors in OPA words', () => {
  const cases = [
    ['x = object.subset(input, {})', '"s"', 'object.subset: operand 1 must be one of {object, set, array} but got string'],
    ['x = object.subset(input, {})', '1', 'object.subset: operand 1 must be one of {object, set, array} but got number'],
    ['x = object.subset(input, {})', 'true', 'object.subset: operand 1 must be one of {object, set, array} but got boolean'],
    ['x = object.subset(input, {})', 'null', 'object.subset: operand 1 must be one of {object, set, array} but got null'],
    ['x = object.subset({}, [1])', null, 'object.subset: operand 2 must be object but got array'],
    ['x = object.subset({}, {1})', null, 'object.subset: operand 2 must be object but got set'],
    ['x = object.subset({}, input)', '"s"', 'object.subset: operand 2 must be object but got string'],
    ['x = object.subset({1}, [1])', null, 'object.subset: operand 2 must be set but got array'],
    ['x = object.subset({1}, {})', null, 'object.subset: operand 2 must be set but got object'],
    ['x = object.subset({1}, input)', '1', 'object.subset: operand 2 must be set but got number'],
    ['x = object.subset([1], {})', null, 'object.subset: operand 2 must be one of {array, set} but got object'],
    ['x = object.subset([1], input)', '"s"', 'object.subset: operand 2 must be one of {array, set} but got string'],
    ['x = object.subset(input, input)', '"s"', 'object.subset: operand 1 must be one of {object, set, array} but got string'],
  ];
  for (const [q, input, message] of cases) {
    const opts = input === null ? {} : { input };
    assert.deepEqual(run(q, opts), [], q);
    assert.throws(
      () => run(q, { ...opts, strict: true }),
      (e) => e.code === 'eval_type_error' && e.message === message,
      q,
    );
  }
});
