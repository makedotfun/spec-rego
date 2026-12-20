// L071-urlquery: urlquery.encode, .decode, .encode_object, .decode_object (DESIGN.md "Leaves").
// Expected outcomes match OPA v1.23.0 over Go's net/url query escaping.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const EXAMPLES = JSON.parse(readFileSync(join(HERE, '..', 'examples', 'L071-urlquery.json'), 'utf8'));

const run = (query, opts = {}) => rego({ query, ...opts });
const evalExpr = (query, opts = {}) => JSON.parse(run(query, opts)).map((r) => r.expressions[0].value);
const lit = (s) => JSON.stringify(s);

function assertRegoError(fn, code, message) {
  assert.throws(fn, (err) => {
    assert.equal(err.name, 'RegoError');
    assert.equal(err.code, code);
    assert.equal(err.message, message);
    return true;
  });
}

test('all examples/L071-urlquery.json cases pass (11 OPA conformance cases)', () => {
  assert.equal(EXAMPLES.length, 11);
  for (const c of EXAMPLES) {
    const opts = { modules: c.modules ?? [], query: c.query, strict: c.strict === true };
    if (c.data !== undefined) opts.data = c.data;
    if (c.input !== undefined) opts.input = c.input;
    const rows = JSON.parse(rego(opts));
    assert.deepEqual(rows.map((r) => r.bindings), c.expect.result, c.id);
  }
});

test('encode: unreserved bytes, space as +, everything else percent-encoded', () => {
  assert.deepEqual(evalExpr('urlquery.encode("")'), ['']);
  assert.deepEqual(evalExpr('urlquery.encode("abcXYZ019-_.~")'), ['abcXYZ019-_.~']);
  assert.deepEqual(evalExpr('urlquery.encode("a b  c")'), ['a+b++c']);
  assert.deepEqual(
    evalExpr(String.raw`urlquery.encode("!\"#$%&'()*+,/:;<=>?@[\\]^` + '`{|}")'),
    ['%21%22%23%24%25%26%27%28%29%2A%2B%2C%2F%3A%3B%3C%3D%3E%3F%40%5B%5C%5D%5E%60%7B%7C%7D'],
  );
  assert.deepEqual(evalExpr(String.raw`urlquery.encode("\u0000\t\n\r")`), ['%00%09%0A%0D']);
  assert.deepEqual(evalExpr('urlquery.encode("é€😀")'), ['%C3%A9%E2%82%AC%F0%9F%98%80']);
  assert.deepEqual(evalExpr('urlquery.encode("a=b+1", out)'), [true]);
});

test('decode: plus, percent bytes of either hex case, UTF-8', () => {
  assert.deepEqual(evalExpr('urlquery.decode("")'), ['']);
  assert.deepEqual(evalExpr('urlquery.decode("a+b%2Bc%20d")'), ['a b+c d']);
  assert.deepEqual(evalExpr('urlquery.decode("%3d%3D%7e%7E")'), ['==~~']);
  assert.deepEqual(evalExpr('urlquery.decode("%00%09%0a")'), ['\u0000\t\n']);
  assert.deepEqual(evalExpr('urlquery.decode("%C3%A9%E2%82%AC%F0%9F%98%80")'), ['é€😀']);
  assert.deepEqual(evalExpr('urlquery.decode("é😀")'), ['é😀']);
});

test('decode: bytes that are no well-formed UTF-8 become U+FFFD, one per byte', () => {
  const r = '\uFFFD';
  assert.deepEqual(evalExpr('urlquery.decode("%ff%fe")'), [r + r]);
  assert.deepEqual(evalExpr('urlquery.decode("%80a")'), [`${r}a`]);
  assert.deepEqual(evalExpr('urlquery.decode("%c0%80")'), [r + r]); // overlong NUL
  assert.deepEqual(evalExpr('urlquery.decode("%e2%82")'), [r + r]); // cut short
  assert.deepEqual(evalExpr('urlquery.decode("%ed%a0%80")'), [r + r + r]); // a surrogate
  assert.deepEqual(evalExpr('urlquery.decode("%f4%90%80%80")'), [r + r + r + r]); // past U+10FFFF
  assert.deepEqual(evalExpr('urlquery.decode("a%ffb")'), [`a${r}b`]);
});

test('encode then decode round-trips', () => {
  const samples = ['', 'a b+c', 'é😀€', '%&=?;', '\n\t\u0000', 'a/b?c=d', '~~~', 'ключ=значение'];
  for (const s of samples) {
    assert.deepEqual(evalExpr(`urlquery.decode(urlquery.encode(${lit(s)}))`), [s], s);
  }
});

test('decode: malformed escapes are builtin errors naming the escape as Go quotes it', () => {
  const bad = [
    ['%zz', '"%zz"'],
    ['%', '"%"'],
    ['%2', '"%2"'],
    ['a%', '"%"'],
    ['%2g', '"%2g"'],
    ['%g2', '"%g2"'],
    ['%é', '"%é"'],
    ['%😀', String.raw`"%` + String.raw`\xf0\x9f"`],
    ['%\u0001a', String.raw`"%` + String.raw`\x01a"`],
    ['%"a', String.raw`"%\"a"`],
    ['%\\a', String.raw`"%\\a"`],
    ['ok%zz', '"%zz"'],
  ];
  for (const [input, quoted] of bad) {
    assertRegoError(
      () => run(`urlquery.decode(${lit(input)})`, { strict: true }),
      'eval_builtin_error',
      `urlquery.decode: invalid URL escape ${quoted}`,
    );
    assert.deepEqual(evalExpr(`urlquery.decode(${lit(input)})`), [], input);
  }
});

test('encode_object: key order, string/array/set values, escaping, empties', () => {
  assert.deepEqual(evalExpr('urlquery.encode_object({})'), ['']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"b": "2", "a": "1"})'), ['a=1&b=2']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"a": ["b+1", "c 2", ""]})'), ['a=b%2B1&a=c+2&a=']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"a": {"y", "x"}})'), ['a=x&a=y']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"a": [], "b": set(), "c": "d"})'), ['c=d']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"": "v", "k": ""})'), ['=v&k=']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"é": "😀", "a": "b"})'), ['a=b&%C3%A9=%F0%9F%98%80']);
  assert.deepEqual(evalExpr('urlquery.encode_object({"a b": "c&d=e"})'), ['a+b=c%26d%3De']);
});

test('decode_object: gathering, empty segments and values, first =, unescaping', () => {
  assert.deepEqual(evalExpr('urlquery.decode_object("")'), [{}]);
  assert.deepEqual(evalExpr('urlquery.decode_object("&")'), [{}]);
  assert.deepEqual(evalExpr('urlquery.decode_object("a=1&&b&a=2&=v&c=")'), [
    { '': ['v'], a: ['1', '2'], b: [''], c: [''] },
  ]);
  assert.deepEqual(evalExpr('urlquery.decode_object("a=b=c")'), [{ a: ['b=c'] }]);
  assert.deepEqual(evalExpr('urlquery.decode_object("=")'), [{ '': [''] }]);
  assert.deepEqual(evalExpr('urlquery.decode_object("a+b=c+d&a%20b=e")'), [{ 'a b': ['c d', 'e'] }]);
  assert.deepEqual(evalExpr('urlquery.decode_object("a=%3b%26")'), [{ a: [';&'] }]);
  assert.deepEqual(evalExpr('urlquery.decode_object("%ff=1&%fe=2")'), [{ '\uFFFD': ['1', '2'] }]);
});

test('decode_object: semicolons and malformed escapes, and which error is reported', () => {
  const semi = 'urlquery.decode_object: invalid semicolon separator in query';
  for (const q of ['a=1;b=2', 'a;b', ';', 'a=%3B;b', '%zz=1&a;b', 'a;b&%zz=1', '%zz=1;a=2']) {
    assertRegoError(
      () => run(`urlquery.decode_object(${lit(q)})`, { strict: true }),
      'eval_builtin_error',
      semi,
    );
  }
  assertRegoError(
    () => run('urlquery.decode_object("%zz=1&%yy=2")', { strict: true }),
    'eval_builtin_error',
    'urlquery.decode_object: invalid URL escape "%zz"',
  );
  assertRegoError(
    () => run('urlquery.decode_object("a=%zz")', { strict: true }),
    'eval_builtin_error',
    'urlquery.decode_object: invalid URL escape "%zz"',
  );
  assert.deepEqual(evalExpr('urlquery.decode_object("a=1;b=2")'), []);
});

test('operand type errors, strict and not', () => {
  const input = (x) => ({ input: JSON.stringify({ x }), strict: true });
  assertRegoError(() => run('urlquery.encode(input.x)', input(1)),
    'eval_type_error', 'urlquery.encode: operand 1 must be string but got number');
  assertRegoError(() => run('urlquery.decode(input.x)', input(null)),
    'eval_type_error', 'urlquery.decode: operand 1 must be string but got null');
  assertRegoError(() => run('urlquery.decode_object(input.x)', input([])),
    'eval_type_error', 'urlquery.decode_object: operand 1 must be string but got array');
  assertRegoError(() => run('urlquery.encode_object(input.x)', input('a=b')),
    'eval_type_error', 'urlquery.encode_object: operand 1 must be object but got string');
  assertRegoError(() => run('urlquery.encode_object(input.x)', input({ a: 1 })),
    'eval_type_error',
    'urlquery.encode_object: operand 1 must be one of {string, array, set} but got number');
  assertRegoError(() => run('urlquery.encode_object(input.x)', input({ a: { b: 'c' } })),
    'eval_type_error',
    'urlquery.encode_object: operand 1 must be one of {string, array, set} but got object');
  assertRegoError(() => run('urlquery.encode_object(input.x)', input({ a: ['b', 1] })),
    'eval_type_error', 'urlquery.encode_object: operand 1 must be string but got number');
  assertRegoError(
    () => run('urlquery.encode_object({"a": {input.x, "b"}})', input(1)),
    'eval_type_error',
    'urlquery.encode_object: operand 1 must be string but got number',
  );
  assert.deepEqual(evalExpr('urlquery.encode(input.x)', { input: '{"x": 1}' }), []);
});
