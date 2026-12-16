// L072-uri: uri.parse, uri.is_valid (Go's net/url) (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's:
// uri.parse reports only the non-empty scheme, hostname, port, path, raw_path, raw_query and fragment, with
// raw_path falling back to the decoded path when Go's RawPath is empty; uri.is_valid is a successful parse of
// a non-empty string.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (expr) => JSON.parse(rego({ query: `x := ${expr}`, strict: true })).map((row) => row.bindings.x);
const parse = (url) => run(`uri.parse(${JSON.stringify(url)})`)[0];
const valid = (url) => run(`uri.is_valid(${JSON.stringify(url)})`)[0];
const fails = (url, message) => {
  assert.throws(() => parse(url), (err) => {
    assert.equal(err.code, 'eval_builtin_error');
    assert.equal(err.message, message);
    return true;
  });
  assert.equal(valid(url), false);
};

test('uri.parse reports the full set of fields, omitting the empty ones', () => {
  assert.deepEqual(parse('https://example.com:8080/api?q=1#top'), {
    scheme: 'https', hostname: 'example.com', port: '8080', path: '/api', raw_path: '/api',
    raw_query: 'q=1', fragment: 'top',
  });
  assert.deepEqual(parse('https://example.com/path'), {
    scheme: 'https', hostname: 'example.com', path: '/path', raw_path: '/path',
  });
  assert.deepEqual(parse('https://example.com?q=1#frag'), {
    scheme: 'https', hostname: 'example.com', raw_query: 'q=1', fragment: 'frag',
  });
  assert.deepEqual(parse(''), {});
  assert.deepEqual(parse('mailto:user@example.com'), { scheme: 'mailto' });
  assert.deepEqual(parse('mailto:user@example.com?subject=hi#frag'), {
    scheme: 'mailto', raw_query: 'subject=hi', fragment: 'frag',
  });
  assert.deepEqual(parse('?q=1'), { raw_query: 'q=1' });
  assert.deepEqual(parse('#frag'), { fragment: 'frag' });
  assert.deepEqual(parse('*'), { path: '*', raw_path: '*' });
});

test('scheme is lowercased, host and port are kept as written, userinfo is dropped', () => {
  assert.deepEqual(parse('HTTPS://User:Pass@EXAMPLE.com:080/a%20b?x=%zz#frag%20ment'), {
    scheme: 'https', hostname: 'EXAMPLE.com', port: '080', path: '/a b', raw_path: '/a b',
    raw_query: 'x=%zz', fragment: 'frag ment',
  });
  assert.deepEqual(parse('http://example.com:'), { scheme: 'http', hostname: 'example.com' });
  assert.deepEqual(parse('//example.com/path'), { hostname: 'example.com', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('///path'), { path: '///path', raw_path: '///path' });
  assert.deepEqual(parse('scheme:/path'), { scheme: 'scheme', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('a/b:c'), { path: 'a/b:c', raw_path: 'a/b:c' });
});

test('raw_path keeps a non-default spelling and falls back to the decoded path otherwise', () => {
  const at = (p) => parse(`https://example.com${p}`);
  assert.equal(at('/path%2Fwith%2Fslashes').raw_path, '/path%2Fwith%2Fslashes');
  assert.equal(at('/path%2Fwith%2Fslashes').path, '/path/with/slashes');
  assert.equal(at('/a%21b').raw_path, '/a!b');
  assert.equal(at("/a%27b").raw_path, "/a'b");
  assert.equal(at('/a%2Ab').raw_path, '/a*b');
  assert.equal(at('/a%28b%29').raw_path, '/a(b)');
  assert.equal(at('/caf%C3%A9').raw_path, '/café');
  assert.equal(at('/%FF').path, '/\ufffd');
  assert.equal(at('/%FF').raw_path, '/\ufffd');
  assert.equal(at('/a%2fb').raw_path, '/a%2fb');
});

test('bracketed hosts must be IPv6 literals, zones included', () => {
  assert.deepEqual(parse('http://[::1]:8080/path'), {
    scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path',
  });
  assert.equal(parse('http://[fe80::1%25en0]:8080/').hostname, 'fe80::1%en0');
  assert.equal(valid('http://[::ffff:1.2.3.4]/'), true);
  fails('http://[invalid', 'uri.parse: parse "http://[invalid": missing \']\' in host');
  fails('http://[1.2.3.4]/', 'uri.parse: parse "http://[1.2.3.4]/": invalid IP-literal');
  fails('http://foo[::1]/', 'uri.parse: parse "http://foo[::1]/": invalid IP-literal');
  fails('http://[foo]/', 'uri.parse: parse "http://[foo]/": invalid host: ParseAddr("foo"): unable to parse IP');
  fails('http://[::1%25]/',
    'uri.parse: parse "http://[::1%25]/": invalid host: ParseAddr("::1%"): zone must be a non-empty string');
});

test('reg-name hosts: escapes, ports and stray brackets follow Go', () => {
  assert.equal(parse('http://foo]bar/').hostname, 'foo]bar');
  assert.equal(parse('http://exa%25mple.com/').hostname, 'exa%mple.com');
  assert.equal(parse('postgres://a:5432,b:5433/db').port, '5433');
  fails('http://exa%6dple.com/',
    'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"');
  fails('http://example.com:٣٤/',
    'uri.parse: parse "http://example.com:٣٤/": invalid port ":٣٤" after host');
  fails('http://a:80:90/', 'uri.parse: parse "http://a:80:90/": invalid port ":80:90" after host');
  fails('http://exa mple.com/', 'uri.parse: parse "http://exa mple.com/": invalid character " " in host name');
});

test('userinfo is validated, and the host is read before it', () => {
  fails('http://a<b@example.com/', 'uri.parse: parse "http://a<b@example.com/": net/url: invalid userinfo');
  fails('http://user name@example.com/',
    'uri.parse: parse "http://user name@example.com/": net/url: invalid userinfo');
  fails('http://user%zz@example.com/',
    'uri.parse: parse "http://user%zz@example.com/": invalid URL escape "%zz"');
  assert.equal(valid('http://user:p@ssword@example.com/'), true);
});

test('scheme and segment errors, control characters, and fragment quoting', () => {
  fails(':foo', 'uri.parse: parse ":foo": missing protocol scheme');
  fails('1a:b', 'uri.parse: parse "1a:b": first path segment in URL cannot contain colon');
  fails('http://example.com/\u0001',
    'uri.parse: parse "http://example.com/\\x01": net/url: invalid control character in URL');
  assert.equal(valid('http://example.com/#\u0001'), true);
  // A failure before the fragment quotes the url without it; a fragment failure quotes the whole.
  fails('http://exa%6dple.com/#frag',
    'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"');
  fails('http://example.com/path#%zz',
    'uri.parse: parse "http://example.com/path#%zz": invalid URL escape "%zz"');
});

test('uri.is_valid', () => {
  assert.equal(valid('https://example.com/path?q=1'), true);
  assert.equal(valid(''), false);
  assert.equal(valid('relative/path?x=1'), true);
  assert.equal(valid('http://[invalid'), false);
});
