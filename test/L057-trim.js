import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, extra = {}) => rego({ query, ...extra });
const bound = (text, value) =>
  `[{"bindings":{"x":${value}},"expressions":[{"text":${JSON.stringify(text)},"value":true}]}]`;

test('trim cuts the cutset, not a prefix, from both ends', () => {
  assert.equal(run('x := trim("...foo.bar...", ".fr")'), bound('x := trim("...foo.bar...", ".fr")', '"oo.ba"'));
  assert.equal(run('x := trim_left("!!foo!!", "!")'), bound('x := trim_left("!!foo!!", "!")', '"foo!!"'));
  assert.equal(run('x := trim_right("!!foo!!", "!")'), bound('x := trim_right("!!foo!!", "!")', '"!!foo"'));
});

test('trim_prefix and trim_suffix cut one exact affix', () => {
  assert.equal(run('x := trim_prefix("foobar", "foo")'), bound('x := trim_prefix("foobar", "foo")', '"bar"'));
  assert.equal(run('x := trim_prefix("foobar", "bar")'), bound('x := trim_prefix("foobar", "bar")', '"foobar"'));
  assert.equal(run('x := trim_suffix("foobar", "bar")'), bound('x := trim_suffix("foobar", "bar")', '"foo"'));
});

test('trim_space cuts Go white space', () => {
  assert.equal(run('x := trim_space(" \\t\\n foo \\r\\n")'),
    bound('x := trim_space(" \\t\\n foo \\r\\n")', '"foo"'));
  assert.throws(
    () => run('x := trim(1, ".")', { strict: true }),
    (err) => err.code === 'eval_type_error'
      && err.message === 'trim: operand 1 must be string but got number',
  );
});
