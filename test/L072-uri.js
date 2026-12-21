// L072-uri: uri.parse, uri.is_valid (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('parse: the parts that are present', () => {
  assert.deepEqual(bound('x := uri.parse("https://example.com:8080/api?q=1#top")'), [{
    scheme: 'https', hostname: 'example.com', port: '8080', path: '/api', raw_path: '/api',
    raw_query: 'q=1', fragment: 'top',
  }]);
  assert.deepEqual(bound('x := uri.parse("https://example.com/path%2Fwith%2Fslashes")'), [{
    scheme: 'https', hostname: 'example.com', path: '/path/with/slashes', raw_path: '/path%2Fwith%2Fslashes',
  }]);
  assert.deepEqual(bound('x := uri.parse("")'), [{}]);
  assert.deepEqual(bound('x := uri.parse("mailto:user@example.com")'), [{ scheme: 'mailto' }]);
  assert.deepEqual(bound('x := uri.parse("http://[::1]:8080/path")'), [{
    scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path',
  }]);
});

test('is_valid: absolute URIs only', () => {
  assert.deepEqual(
    bound('x := [uri.is_valid("https://example.com/path?q=1"), uri.is_valid(""), uri.is_valid("http://[invalid"), uri.is_valid("/relative/path"), uri.is_valid("mailto:user@example.com")]'),
    [[true, false, false, false, true]],
  );
});

test('parse failures carry Go messages', () => {
  assert.throws(
    () => rego({ query: 'x := uri.parse("http://a<b@example.com/")', strict: true }),
    /uri\.parse: parse "http:\/\/a<b@example\.com\/": net\/url: invalid userinfo/,
  );
  assert.throws(
    () => rego({ query: 'x := uri.parse("http://exa%6dple.com/")', strict: true }),
    /invalid URL escape "%6d"/,
  );
});
