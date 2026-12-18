// L064-json-patch: json.patch (RFC 6902 as OPA's edit tree runs it) and json.pointer_escape. Expected outcomes are
// OPA v1.23.0's, recorded from the reference binary.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON of the binding x of `x := <expr>`, or `ERR <code>: <message>`.
function val(expr, input) {
  try {
    const rows = JSON.parse(rego({ query: `x := ${expr}`, strict: true, ...(input === undefined ? {} : { input }) }));
    return rows.length === 0 ? 'undefined' : JSON.stringify(rows[0].bindings.x);
  } catch (err) {
    return `ERR ${err.code}: ${err.message}`;
  }
}

const patch = (doc, ops) => val(`json.patch(${doc}, ${ops})`);

test('add, remove, move and copy edit a document in order', () => {
  assert.equal(patch('{"a":[1,2,3]}', '[{"op":"add","path":"/a/1","value":9},{"op":"remove","path":"/a/0"}]'), '{"a":[9,2,3]}');
  assert.equal(patch('{"a":1}', '[{"op":"move","from":"/a","path":"/b"},{"op":"copy","from":"/b","path":"/c"}]'), '{"b":1,"c":1}');
  assert.equal(patch('{"a":[1]}', '[{"op":"add","path":"/a/-","value":2}]'), '{"a":[1,2]}');
});

test('a path may be an array of segments, and a set is edited by its element', () => {
  assert.equal(patch('{"a":{1,2}}', '[{"op":"add","path":["a",3],"value":3}]'), '{"a":[1,2,3]}');
});

test('a failed test, an unknown op and a missing target are builtin errors', () => {
  assert.equal(
    patch('{"a":1}', '[{"op":"test","path":"/a","value":2}]'),
    'ERR eval_builtin_error: json.patch: value from EditTree != patch value.\n\nExpected: 2\n\nFound: 1',
  );
  assert.equal(patch('{"a":1}', '[{"op":"bogus","path":"/a"}]'), "ERR eval_builtin_error: json.patch: unrecognized op: 'bogus'");
  assert.equal(patch('{"a":1}', '[{"op":"replace","path":"/z","value":2}]'), 'ERR eval_builtin_error: json.patch: cannot delete child key "z" that does not exist');
});

test('pointer_escape writes ~ and / as ~0 and ~1', () => {
  assert.equal(val('json.pointer_escape("a/b~c")'), '"a~1b~0c"');
});
