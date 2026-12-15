// L063-json-remove: `json.remove(object, paths)` unit tests matched against OPA v1.23.0.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function removeResult(docLiteral, pathsLiteral) {
  const mod = `package rem\nout := json.remove(${docLiteral}, ${pathsLiteral})`;
  const parsed = JSON.parse(rego({ modules: [mod], query: 'data.rem.out = res' }));
  return parsed[0].bindings.res;
}

function removeWithInput(payload, strict = true) {
  const mod = 'package rem\nout := json.remove(input.doc, input.paths)';
  const res = rego({ modules: [mod], input: JSON.stringify(payload), query: 'data.rem.out', strict });
  const rows = JSON.parse(res);
  return rows.length === 0 ? null : rows[0].expressions[0].value;
}

test('json.remove deletes targeted nested keys across sets, arrays, and shared prefixes', () => {
  assert.deepEqual(
    removeResult('{"cfg": {"host": {"port": 80, "tls": true}}, "env": "prod"}', '{"cfg/host/port"}'),
    { cfg: { host: { tls: true } }, env: 'prod' },
  );
  assert.deepEqual(
    removeResult('{"cfg": {"host": {"port": 80, "tls": true}}, "env": "prod"}', '["cfg/host/port", "env"]'),
    { cfg: { host: { tls: true } } },
  );
  assert.deepEqual(
    removeResult('{"cfg": {"host": {"port": 80, "tls": true}, "env": "prod"}}', '{"cfg/host/port", "cfg/env"}'),
    { cfg: { host: { tls: true } } },
  );
  assert.deepEqual(
    removeResult('{"cfg": {"host": 80}, "keep": 1}', '{"cfg", "cfg/host"}'),
    { keep: 1 },
  );
  assert.deepEqual(
    removeResult('{"cfg": {"host": 80}, "keep": 1}', '{"cfg", "keep"}'),
    {},
  );
  assert.deepEqual(
    removeResult('{"cfg": {"host": 80}, "keep": 1}', '{"cfg/host", "keep"}'),
    { cfg: {} },
  );
  assert.deepEqual(removeResult('{"only": 1}', 'set()'), { only: 1 });
  assert.deepEqual(removeResult('{}', '{"missing/leaf"}'), {});
});

test('json.remove handles arrays, number-keyed objects, segment lists, and mixed roots', () => {
  assert.deepEqual(
    removeResult('{"items": [{"keep": 1, "drop": 2}, {"all": 3}]}', '{"items/0/drop", "items/1"}'),
    { items: [{ keep: 1 }] },
  );
  assert.deepEqual(
    removeResult('{"items": [{"1": ["x", "y", "z"]}, {"other": 0}]}', '{"items/0/1/2"}'),
    { items: [{ 1: ['x', 'y'] }, { other: 0 }] },
  );
  assert.deepEqual(
    removeResult('{"items": [10, 20, 30, 40]}', '[["items", "0"], ["items", 2], "items/03"]'),
    { items: [20, 30, 40] },
  );
  assert.deepEqual(
    removeResult('{"a": {"b": {"c": 1, "d": 2, "x": 3}}, "e": 4}', '{"a/b/d", ["a", "b", "c"]}'),
    { a: { b: { x: 3 } }, e: 4 },
  );
  assert.deepEqual(
    removeResult('{"s": {"x", "y", "z"}}', '["s/y"]'),
    { s: ['x', 'z'] },
  );
  assert.deepEqual(
    removeResult('{"s": {{"id": 1, "secret": "a"}, {"id": 1, "secret": "b"}}}', '[["s", {"id": 1, "secret": "a"}, "secret"], ["s", {"id": 1, "secret": "b"}, "secret"]]'),
    { s: [{ id: 1 }] },
  );
  assert.deepEqual(
    removeResult('{1: "num", "1": "str", false: "f", ["k"]: "arr"}', '[[1], [false], [["k"]]]'),
    { 1: 'str' },
  );
  assert.deepEqual(
    removeResult('{"scalar": 42}', '["scalar/deep"]'),
    { scalar: 42 },
  );
});

test('json.remove interprets slashes, empty path segments, ~0/~1 escapes, and leaves inputs untouched', () => {
  assert.deepEqual(removeResult('{"k": 1, "": 2}', '[""]'), { k: 1, '': 2 });
  assert.deepEqual(removeResult('{"k": 1, "": 2}', '["/"]'), { k: 1 });
  assert.deepEqual(removeResult('{"k": 1, "": {"k": 2}}', '["//k"]'), { '': { k: 2 } });
  assert.deepEqual(removeResult('{"k": {"": 1, "ok": 2}}', '["k/"]'), { k: { ok: 2 } });
  assert.deepEqual(removeResult('{"k": {"": {"sub": 1}, "ok": 2}}', '["k//sub"]'), { k: { '': {}, ok: 2 } });
  assert.deepEqual(removeResult('{"k": 1, "": 2}', '[[]]'), { k: 1, '': 2 });
  assert.deepEqual(removeResult('{"k": 1, "": 2}', '[[""]]'), { k: 1 });
  assert.deepEqual(
    removeResult('{"p/q": 1, "p~q": 2, "p~1q": 3, "keep": 4}', '["p~1q", "p~0q", "p~01q"]'),
    { keep: 4 },
  );
  assert.deepEqual(
    removeResult('{"p/q": 1, "p~1q": 2}', '[["p~1q"]]'),
    { 'p/q': 1 },
  );
  const checkOriginal = [
    'package rem',
    'preserved if {',
    '  base := {"k1": {"sub": 1, "keep": 2}}',
    '  a := json.remove(base, {"k1"})',
    '  b := json.remove(base, {"k1/sub"})',
    '  a == {}',
    '  b == {"k1": {"keep": 2}}',
    '  base == {"k1": {"sub": 1, "keep": 2}}',
    '}',
  ].join('\n');
  assert.equal(JSON.parse(rego({ modules: [checkOriginal], query: 'data.rem.preserved' }))[0].expressions[0].value, true);
});

test('json.remove reports OPA eval_type_error messages on invalid dynamic operands', () => {
  for (const [doc, type] of [['abc', 'string'], [42, 'number'], [false, 'boolean'], [[1], 'array']]) {
    assert.throws(
      () => removeWithInput({ doc, paths: ['a/b'] }, true),
      (err) => err.code === 'eval_type_error' && err.message === `json.remove: operand 1 must be object but got ${type}`,
    );
  }
  for (const [paths, type] of [['abc', 'string'], [42, 'number'], [true, 'boolean'], [{ a: 1 }, 'object']]) {
    assert.throws(
      () => removeWithInput({ doc: { a: 1 }, paths }, true),
      (err) => err.code === 'eval_type_error' && err.message === `json.remove: operand 2 must be one of {set, array} but got ${type}`,
    );
  }
  for (const [elem, type] of [[9, 'number'], [{ x: 1 }, 'object']]) {
    assert.throws(
      () => removeWithInput({ doc: { a: 1 }, paths: [elem] }, true),
      (err) =>
        err.code === 'eval_type_error'
        && err.message === `json.remove: operand 2 must be one of {set, array} containing string paths or array of path segments but got ${type}`,
    );
    assert.equal(removeWithInput({ doc: { a: 1 }, paths: [elem] }, false), null);
  }
});
