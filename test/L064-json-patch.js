// L064-json-patch. Use the public evaluator to exercise both error modes.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const query = 'json.patch(input.doc, input.ops)';
const rows = (query, input, strict = true) => JSON.parse(rego({ query, input, strict }));
const value = (query, input) => rows(query, input)[0].expressions[0].value;
const patch = (doc, ...ops) => value(query, JSON.stringify({ doc, ops }));
const add = (path, value) => ({ op: 'add', path, value });
const remove = path => ({ op: 'remove', path });

function failure(doc, ops, message, code = 'eval_builtin_error') {
  const input = JSON.stringify({ doc, ops });
  assert.deepEqual(rows(query, input, false), []);
  assert.throws(() => rego({ query, input, strict: true }), { name: 'RegoError', code, message: 'json.patch: ' + message });
}

test('pointer escape preserves Unicode and encodes each character once', () => {
  for (const key of ['', '🌎/東京', '/~0~1', 'a//b', '~~', '~01', '__proto__']) {
    const escaped = value('json.pointer_escape(input)', JSON.stringify(key));
    assert.equal(escaped, key.replaceAll('~', '~0').replaceAll('/', '~1'));
    assert.deepEqual(patch({}, add('/' + escaped, true)), { [key]: true });
  }
  assert.equal(value('json.pointer_escape("a/~1")'), 'a~1~01');
  assert.throws(() => rows('json.pointer_escape(input)', 'null'), {
    code: 'eval_type_error', message: 'json.pointer_escape: operand 1 must be string but got null',
  });
});

test('strings decode escapes while array segments retain their types and spelling', () => {
  const doc = patch({}, add('///~01', null), add(['~01'], false), add('a', {}), add('/a/', []));
  assert.deepEqual(doc, { '~1': null, '~01': false, a: { '': [] } });
  assert.deepEqual(value('json.patch({1:"n","1":"s"}, [{"op":"remove","path":[1.0]}])'), { 1: 's' });
  assert.deepEqual(value('json.patch({[1]:[]}, [{"op":"add","path":[[1],0],"value":3}])[[1]]'), [3]);
});

test('move removes before indexing the destination and dash appends', () => {
  assert.deepEqual(patch(['a', 'b', 'c'], { op: 'move', from: '/0', path: '/2' }, add('/-', null)), ['b', 'c', 'a', null]);
  assert.deepEqual(patch([1, 2], add([1], 4), remove('/0'), { op: 'replace', path: '/1', value: false }), [4, false]);
  assert.deepEqual(patch([1], add('/1.0', 2), add('/+2', 3)), [1, 2, 3]);
});

test('copy snapshots previous edits and does not alias the source or input', () => {
  const ops = [add('/a/-', 2), { op: 'copy', from: '/a', path: '/b' }, remove('/a/0'), add('/b/-', 3)];
  const input = JSON.stringify({ doc: { a: [1] }, ops });
  assert.deepEqual(value('[json.patch(input.doc, input.ops), input.doc]', input), [{ a: [2], b: [1, 2, 3] }, { a: [1] }]);
  assert.deepEqual(patch({ a: 1 }, { op: 'copy', from: '', path: '/b' }), { a: 1, b: { a: 1 } });
});

test('whole-document edits and missing subexpressions', () => {
  assert.deepEqual(patch(null, add([], { a: 1 }), { op: 'replace', path: '', value: [] }, add('/-', 3)), [3]);
  assert.equal(patch({}, remove(''), add([], false)), false);
  assert.deepEqual(rows(query, JSON.stringify({ doc: 1, ops: [remove('')] })), []);
  assert.deepEqual(rows('json.patch({}, [{"op":"add","path":"/a","value":input.missing}])'), []);
  failure({}, [remove(''), remove('')], 'deleted node encountered during delete operation');
});

test('set keys are values, including members changed by nested edits', () => {
  const ops = '[{"op":"add","path":[[1,2],"-"],"value":3},{"op":"remove","path":[[1,2,3]]}]';
  assert.deepEqual(value('json.patch({[1,2],true}, ' + ops + ')'), [true]);
  assert.deepEqual(value('json.patch({"x"}, [{"op":"add","path":"/x","value":"x"}])'), ['x']);
  assert.throws(() => rows('json.patch({1}, [{"op":"add","path":[2],"value":3}])'), {
    code: 'eval_builtin_error', message: 'json.patch: set key 2 does not equal value to be inserted 3',
  });
});

test('test compares Rego values exactly and aborts the complete patch on mismatch', () => {
  const ok = 'json.patch({3,1}, [{"op":"test","path":"","value":{1.0,3}}], out)';
  assert.deepEqual(rows(ok)[0].bindings, { out: [1, 3] });
  const big = '900719925474099312345';
  const input = '{"doc":[' + big + '],"ops":[{"op":"copy","from":"/0","path":""}]}';
  assert.ok(rego({ query, input, strict: true }).includes('"value":' + big));
  failure({}, [add('/a', [true]), { op: 'test', path: '/a', value: [false] }],
    'value from EditTree != patch value.\n\nExpected: [false]\n\nFound: [true]');
});

test('validate operation fields in the same order as the evaluator', () => {
  failure({}, null, 'operand 2 must be array but got null', 'eval_type_error');
  failure({}, [false], 'must be an array of JSON-Patch objects, but at least one element is not an object');
  failure({}, [{}], "missing required attribute 'path'");
  failure({}, [{ path: null }], "missing required attribute 'op'");
  failure({}, [{ path: null, op: false }], "attribute 'op' must be a string but found: boolean");
  failure({}, [{ op: 'move', path: '' }], "missing required attribute 'from'");
  failure({}, [{ op: 'add', path: '/a' }], "missing required attribute 'value'");
  failure({}, [{ op: 'replace', path: '/a' }], 'cannot delete child key "a" that does not exist');
  failure({}, [{ op: 'no', path: '' }], "unrecognized op: 'no'");
  failure({}, [remove(2)], 'operand 2 must be one of {set, array} containing string paths or array of path segments but got number',
    'eval_type_error');
});

test('invalid indices, out-of-range edits and scalar traversal', () => {
  failure([], [add('/01', 2)], 'leading zeros are not allowed in JSON paths');
  failure([], [add('/9223372036854775808', 2)], 'invalid string for indexing');
  failure([], [add([0.5], 2)], 'invalid number type for indexing');
  failure([], [add([true], 2)], 'invalid type for indexing');
  failure([], [add('/1', 2)], 'index for array insertion out of bounds');
  failure([], [remove('/-')], 'index for array delete out of bounds');
  failure([1], [{ op: 'copy', from: '/-', path: '' }], 'path 1 does not exist in array term [1]');
  failure(null, [add('/x', 1)], 'expected composite type, found value: null (type: ast.Null)');
  failure(false, [remove('/x/y')], 'expected composite type for path "x", found value: false (type: ast.Boolean)');
});

test('deletions retain the node kind until a new value is inserted', () => {
  failure({ a: null }, [remove('/a'), remove('/a')], 'cannot delete the already deleted scalar node for key "a"');
  failure({ a: [] }, [remove('/a'), add('/a/-', 1)], 'cannot unfold the already deleted composite node for key "a"');
  assert.deepEqual(patch({ a: [] }, remove('/a'), add('/a', {}), add('/a/x', 1)), { a: { x: 1 } });
});
