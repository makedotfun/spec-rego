// L079-glob: glob.match with delimiters (gobwas/glob semantics), glob.quote_meta. Expected outcomes are
// OPA v1.23.0's (gobwas/glob v1.1.0, the version its go.mod pins).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('stars and delimiters', () => {
  is('glob.match("*.github.com", ["."], "api.github.com")', 'true');
  is('glob.match("*.github.com", [], "api.cdn.github.com")', 'false');
  is('glob.match("*hub.com", null, "api.cdn.github.com")', 'true');
  is('glob.match("api.**.com", [], "api.cdn.github.com")', 'true');
  is('glob.match("*:github:com", [":"], "api:github:com")', 'true');
  is('glob.match("*/*:*", ["/", ":"], "registry.example.com/library/nginx:latest")', 'false');
  is('glob.match("*/*/*:*", ["/", ":"], "registry.example.com/library/nginx:latest")', 'true');
  is('glob.match("*", ["."], "foo.bar")', 'false');
  is('glob.match("*", null, "foo.bar")', 'true');
  is('glob.match("", [], "")', 'true');
  is('glob.match("", [], "a")', 'false');
});

test('super is not a globstar', () => {
  is('glob.match("a/**/b", null, "a/b")', 'false');
  is('glob.match("a/**/b", null, "a//b")', 'true');
  is('glob.match("**/x", null, "x")', 'false');
  is('glob.match("{**/,}x", null, "x")', 'true');
  is('glob.match("***", ["."], "a.b")', 'true');
  is('glob.match("a/*/b", null, "a/b")', 'false');
  is('glob.match("a/*/b", null, "a/x/b")', 'true');
});

test('single and classes', () => {
  is('glob.match("?at", [], "cat")', 'true');
  is('glob.match("?at", [], "at")', 'false');
  is('glob.match("?", [], ".")', 'false');
  is('glob.match("?", null, ".")', 'true');
  is('glob.match("?", null, "")', 'false');
  is('glob.match("[abc]at", [], "bat")', 'true');
  is('glob.match("[abc]at", [], "lat")', 'false');
  is('glob.match("[!abc]at", [], "lat")', 'true');
  is('glob.match("[a-c]at", [], "cat")', 'true');
  is('glob.match("[!a-c]at", [], "cat")', 'false');
  is('glob.match("[.]", [], ".")', 'true');
  is('glob.match("[!0-9]", null, "")', 'false');
});

test('class edges the lexer decides', () => {
  is('glob.match("[]-a]", [], "^")', 'true');
  is('glob.match("[]-a]", [], "b")', 'false');
  is('glob.match("[-a]", [], "-")', 'true');
  is('glob.match("[a\\\\-z]", [], "-")', 'true');
  is('glob.match("[\\\\-a]", [], "^")', 'true');
  is('glob.match("[\\\\-a]", [], "-")', 'false');
});

test('alternatives and escapes', () => {
  is('glob.match("{cat,bat,[fr]at}", [], "rat")', 'true');
  is('glob.match("{cat,bat,[fr]at}", [], "at")', 'false');
  is('glob.match("{,a}", [], "")', 'true');
  is('glob.match("{a,}", [], "")', 'true');
  is('glob.match("{a{b,c}d,e}", [], "acd")', 'true');
  is('glob.match("{a{b,c}d,e}", [], "ad")', 'false');
  is('glob.match("\\\\*", null, "*")', 'true');
  is('glob.match("\\\\*", null, "a")', 'false');
  is('glob.match("a}b", [], "a}b")', 'true');
  is('glob.match("a]b", [], "a]b")', 'true');
  is('glob.match("a,b", [], "a,b")', 'true');
});

test('runes, not bytes or UTF-16 units', () => {
  is('glob.match("?", [], "é")', 'true');
  is('glob.match("??", [], "é")', 'false');
  is('glob.match("?", [], "😀")', 'true');
  is('glob.match("héllo", [], "héllo")', 'true');
});

test('quote_meta', () => {
  is('glob.quote_meta("*.github.com")', '"\\\\*.github.com"');
  is('glob.quote_meta("a*b?c[d]e{f}g\\\\h")', '"a\\\\*b\\\\?c\\\\[d\\\\]e\\\\{f\\\\}g\\\\\\\\h"');
  is('glob.quote_meta("a,b!c-d")', '"a,b!c-d"');
  is('glob.quote_meta("")', '""');
  is('glob.match(glob.quote_meta("{a,b}*"), [], "{a,b}*")', 'true');
  is('glob.match(glob.quote_meta("{a,b}*"), [], "a")', 'false');
});

test('operand refusals, in OPA words', () => {
  fails('glob.match(input, [], "a")', 'eval_type_error', 'glob.match: operand 1 must be string but got number', '1');
  fails('glob.match("a", [], input)', 'eval_type_error', 'glob.match: operand 3 must be string but got number', '1');
  fails('glob.match("a", input, "a")', 'eval_type_error', 'glob.match: operand 2 must be one of {array, null} but got string', '"."');
  fails('glob.match("a", input, "a")', 'eval_type_error', 'glob.match: operand 2 must be array of strings but got array containing number', '[1]');
  fails('glob.match("a", input, "a")', 'eval_type_error', 'glob.match: operand 2 must be array of runes but got array containing string', '["::"]');
  fails('glob.match("a", input, "a")', 'eval_type_error', 'glob.match: operand 2 must be array of runes but got array containing string', '[""]');
  fails('glob.quote_meta(input)', 'eval_type_error', 'glob.quote_meta: operand 1 must be string but got number', '1');
});

test('malformed patterns, gobwas syntax errors', () => {
  fails('glob.match("{a,b", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unclosed `{`');
  fails('glob.match("[abc", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unexpected end of input');
  fails('glob.match("[z-a]", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 5: range hi character is less than lo');
  fails('glob.match("[]", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 2: could not parse range');
  fails('glob.match("[!]", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 3: could not parse range');
  fails('glob.match("[a-cx]", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 5: expected close range character');
  fails('glob.match("ab\\\\", [], "ab")', 'eval_builtin_error', 'glob.match: glob: syntax error at 3: trailing backslash');
  fails('glob.match("[a-]", [], "a")', 'eval_builtin_error', 'glob.match: glob: syntax error at 4: unexpected end of input');
  is('glob.match("{a,b", [], "a")', undefined);
  is('glob.match("a", ["::"], "a")', undefined);
});
