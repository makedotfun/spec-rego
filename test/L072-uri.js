// L072-uri: uri.parse and uri.is_valid (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// Go's net/url underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, input) => JSON.parse(rego({ query, input: JSON.stringify(input), strict: true }));
const value = (query, input) => run(query, input)[0].bindings.x;
const parse = (url) => value('x := uri.parse(input)', url);
const isValid = (url) => value('x := uri.is_valid(input)', url);

test('parse answers the non-empty fields', () => {
  assert.deepEqual(parse('https://example.com:8080/api?q=1#top'), {
    scheme: 'https', hostname: 'example.com', port: '8080',
    path: '/api', raw_path: '/api', raw_query: 'q=1', fragment: 'top',
  });
  assert.deepEqual(parse('https://example.com/path'), {
    scheme: 'https', hostname: 'example.com', path: '/path', raw_path: '/path',
  });
  assert.deepEqual(parse('http://[::1]:8080/path'), {
    scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path',
  });
  assert.deepEqual(parse(''), {});
  assert.deepEqual(parse('mailto:user@example.com'), { scheme: 'mailto' });
});

test('raw_path re-escapes segment by segment', () => {
  assert.deepEqual(parse('https://example.com/path%2Fwith%2Fslashes'), {
    scheme: 'https', hostname: 'example.com',
    path: '/path/with/slashes', raw_path: '/path%2Fwith%2Fslashes',
  });
  assert.equal(parse('https://example.com/a%21b').raw_path, '/a!b');
  assert.equal(parse('https://example.com/a%27b').raw_path, "/a'b");
});

test('a bad URL is Go\u2019s parse error', () => {
  for (const [url, message] of [
    ['http://exa%6dple.com/', 'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"'],
    ['http://a<b@example.com/', 'uri.parse: parse "http://a<b@example.com/": net/url: invalid userinfo'],
    ['http://[invalid', 'uri.parse: parse "http://[invalid": missing \']\' in host'],
  ]) {
    assert.throws(() => parse(url), (err) => {
      assert.deepEqual([err.code, err.message], ['eval_builtin_error', message]);
      return true;
    });
  }
});

test('is_valid judges the text', () => {
  assert.equal(isValid('https://example.com/path?q=1'), true);
  assert.equal(isValid(''), false);
  assert.equal(isValid('http://[invalid'), false);
  assert.equal(isValid('http://foo]bar/'), true);
});
