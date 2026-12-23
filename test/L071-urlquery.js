// L071-urlquery tests: encode/decode and encode_object/decode_object.
import assert from 'node:assert/strict';
import { evalQuery } from '../src/index.js';

async function q(expr) {
  const r = await evalQuery('x := ' + expr);
  return r[0].bindings.x;
}

assert.equal(await q('urlquery.encode("a b&c=d")'), 'a+b%26c%3Dd');
assert.equal(await q('urlquery.encode("café")'), 'caf%C3%A9');
assert.equal(await q('urlquery.encode("a/b?c#d")'), 'a%2Fb%3Fc%23d');
assert.equal(await q('urlquery.encode("-_.~Az09")'), '-_.~Az09');
assert.equal(await q('urlquery.decode("a+b%26c%3Dd")'), 'a b&c=d');
assert.equal(await q('urlquery.decode("caf%C3%A9")'), 'café');
assert.equal(await q('urlquery.decode("%2f%2F")'), '//');
await assert.rejects(q('urlquery.decode("%zz")'));
await assert.rejects(q('urlquery.encode(1)'));
assert.equal(await q('urlquery.encode_object({"b": "2", "a": ["1", "x y"]})'), 'a=1&a=x+y&b=2');
assert.equal(await q('urlquery.encode_object({})'), '');
assert.equal(await q('urlquery.encode_object({"a b": "c&d"})'), 'a+b=c%26d');
await assert.rejects(q('urlquery.encode_object({"a": 1})'));
await assert.rejects(q('urlquery.encode_object("a=1")'));
assert.deepEqual(await q('urlquery.decode_object("a=1&a=x+y&b=2")'), { a: ['1', 'x y'], b: ['2'] });
assert.deepEqual(await q('urlquery.decode_object("")'), {});
assert.deepEqual(await q('urlquery.decode_object("flag")'), { flag: [''] });
assert.deepEqual(await q('urlquery.decode_object("a=")'), { a: [''] });
assert.deepEqual(await q('urlquery.decode_object("a=1&&b=2")'), { a: ['1'], b: ['2'] });
await assert.rejects(q('urlquery.decode_object("a=1;b=2")'));
await assert.rejects(q('urlquery.decode_object("%zz=1")'));
console.log('L071-urlquery ok');
