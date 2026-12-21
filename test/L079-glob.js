// L079-glob: glob.match with delimiters, glob.quote_meta. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr) => {
  const out = rego({ query: `x := ${expr}` });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected) => assert.equal(valueOf(expr), expected, expr);

test('* and ? stop at a delimiter', () => {
  is('glob.match("*.github.com", ["."], "api.github.com")', 'true');
  is('glob.match("*.github.com", ["."], "api.not-github.com")', 'false');
  is('glob.match("*", ["."], "foo.bar")', 'false');
  is('glob.match("*", [], "foo.bar")', 'false');
  is('glob.match("*", null, "foo.bar")', 'true');
  is('glob.match("?at", ["f"], "bat")', 'true');
  is('glob.match("?at", ["f"], "fat")', 'false');
});

test('** crosses delimiters', () => {
  is('glob.match("api.**.com", ["."], "api.cdn.github.com")', 'true');
  is('glob.match("**/x", null, "x")', 'false');
  is('glob.match("{**/,}x", null, "x")', 'true');
  is('glob.match("a/**/b", null, "a//b")', 'true');
  is('glob.match("a/**/b", null, "a/b")', 'false');
});

test('classes and alternatives', () => {
  is('glob.match("[abc]at", [], "cat")', 'true');
  is('glob.match("[abc]at", [], "fat")', 'false');
  is('glob.match("[!abc]at", [], "fat")', 'true');
  is('glob.match("[a-c]at", [], "bat")', 'true');
  is('glob.match("[!a-c]at", [], "bat")', 'false');
  is('glob.match("{cat,bat,[fr]at}", [], "rat")', 'true');
  is('glob.match("{cat,bat,[fr]at}", [], "at")', 'false');
});

test('escapes and quote_meta', () => {
  is('glob.match("\\\\*", null, "*")', 'true');
  is('glob.match("\\\\*", null, "a")', 'false');
  is('glob.quote_meta("*.github.com")', '"\\\\*.github.com"');
  is('glob.quote_meta("[a]{b}\\\\c?")', '"\\\\[a\\\\]\\\\{b\\\\}\\\\\\\\c\\\\?"');
});

test('operand errors', () => {
  assert.throws(() => rego({ query: 'x := glob.match("*", input, "a")', input: '1', strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, 'glob.match: operand 2 must be one of {array, null} but got number');
    return true;
  });
  assert.throws(() => rego({ query: 'x := glob.match("*", input, "a")', input: '[1]', strict: true }), (err) => {
    assert.equal(err.code, 'eval_type_error');
    assert.equal(err.message, 'glob.match: operand 2 must be array of strings but got array containing number');
    return true;
  });
  assert.throws(() => rego({ query: 'x := glob.match("[", null, "a")', strict: true }), (err) => {
    assert.equal(err.code, 'eval_builtin_error');
    assert.match(err.message, /^glob\.match: glob: syntax error at /);
    return true;
  });
});
