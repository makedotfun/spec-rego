import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function evaluate(query) {
  return JSON.parse(rego({ query }))[0].expressions[0].value;
}

test('object selectors ignore their values and preserve complete subtrees', () => {
  const source = '{"x":{"a":1,"b":2},"y":false,"z":null}';
  const keys = '{"x":{"a":0},"z":"y","absent":true}';
  assert.deepEqual(evaluate(`object.filter(${source}, ${keys})`), { x: { a: 1, b: 2 }, z: null });
  assert.deepEqual(evaluate(`object.remove(${source}, ${keys})`), { y: false });
});

test('membership uses Rego equality without string coercion or path traversal', () => {
  const source = '{[1,2]:"pair", 1:"number", "1":"text", "a/b":"literal", "a":{"b":false}}';
  const keys = '[[1.0,2],1.0,1,"a/b","missing"]';
  assert.deepEqual(evaluate(`object.remove(${source}, ${keys})`), { '1': 'text', a: { b: false } });
  assert.equal(evaluate(`object.filter(${source}, ${keys}) == {[1,2]:"pair",1:"number","a/b":"literal"}`), true);
});

test('sets match composite keys structurally and empty selectors match nothing', () => {
  const source = '{{"a":1,"b":2}:false, null:0}';
  assert.equal(evaluate(`object.filter(${source}, {{"b":2,"a":1}}) == {{"a":1,"b":2}:false}`), true);
  for (const keys of ['[]', '{}', 'set()']) {
    assert.deepEqual(evaluate(`object.filter(${source}, ${keys})`), {});
    assert.equal(evaluate(`object.remove(${source}, ${keys}) == ${source}`), true);
  }
});

test('dynamic operand failures are ordered and respect strict mode', () => {
  for (const name of ['object.filter', 'object.remove']) {
    const query = `${name}(input.doc, input.keys)`;
    for (const [doc, message] of [
      [[], 'operand 1 must be object but got array'],
      [{}, 'operand 2 must be one of {object, set, array} but got null'],
    ]) {
      const input = JSON.stringify({ doc, keys: null });
      assert.deepEqual(JSON.parse(rego({ query, input })), []);
      assert.throws(() => rego({ query, input, strict: true }), {
        code: 'eval_type_error', message: `${name}: ${message}`,
      });
    }
  }
});
