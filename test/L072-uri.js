// L072-uri: uri.parse, uri.is_valid (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's, Go's net/url
// underneath: the first tests are the leaf's examples, the rest the places a quick port goes wrong.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, u, options = {}) => rego({ query, input: JSON.stringify({ u }), ...options });
const parse = (u) => JSON.parse(run('x := uri.parse(input.u)', u))[0].bindings.x;
const valid = (u) => JSON.parse(run('x := uri.is_valid(input.u)', u))[0].bindings.x;

function parseError(u, message) {
  assert.throws(() => run('x := uri.parse(input.u)', u, { strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
  assert.equal(valid(u), false);
}

test('the examples: full, partial, IPv6, encoded and opaque URLs', () => {
  assert.deepEqual(parse('https://example.com:8080/api?q=1#top'), {
    scheme: 'https', hostname: 'example.com', port: '8080', path: '/api', raw_path: '/api',
    raw_query: 'q=1', fragment: 'top',
  });
  assert.deepEqual(parse('https://example.com/path'),
    { scheme: 'https', hostname: 'example.com', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('https://example.com:443/path'),
    { scheme: 'https', hostname: 'example.com', port: '443', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('https://example.com?q=1#frag'),
    { scheme: 'https', hostname: 'example.com', raw_query: 'q=1', fragment: 'frag' });
  assert.deepEqual(parse('http://[::1]:8080/path'),
    { scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('https://example.com/path%2Fwith%2Fslashes'), {
    scheme: 'https', hostname: 'example.com', path: '/path/with/slashes', raw_path: '/path%2Fwith%2Fslashes',
  });
  assert.deepEqual(parse('https://example.com/plain/path'),
    { scheme: 'https', hostname: 'example.com', path: '/plain/path', raw_path: '/plain/path' });
  assert.deepEqual(parse(''), {});
  assert.deepEqual(parse('mailto:user@example.com'), { scheme: 'mailto' });
  assert.deepEqual(parse('http://foo]bar/'),
    { scheme: 'http', hostname: 'foo]bar', path: '/', raw_path: '/' });
  for (const [escaped, plain] of [['a%21b', 'a!b'], ['a%27b', "a'b"], ['a%2Ab', 'a*b'], ['a%28b%29', 'a(b)']]) {
    assert.deepEqual(parse(`https://example.com/${escaped}`), {
      scheme: 'https', hostname: 'example.com', path: `/${plain}`, raw_path: `/${plain}`,
    });
  }
});

test('the examples: uri.is_valid and the strict errors', () => {
  assert.equal(valid('https://example.com/path?q=1'), true);
  assert.equal(valid(''), false);
  assert.equal(valid('http://[invalid'), false);
  assert.equal(valid('http://exa%6dple.com/'), false);
  assert.equal(valid('http://a<b@example.com/'), false);
  assert.equal(valid('http://user name@example.com/'), false);
  assert.equal(valid('http://example.com:٣٤/'), false);
  assert.equal(valid('http://foo]bar/'), true);
  parseError('http://exa%6dple.com/',
    'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"');
  parseError('http://a<b@example.com/',
    'uri.parse: parse "http://a<b@example.com/": net/url: invalid userinfo');
  parseError('http://example.com:٣٤/',
    'uri.parse: parse "http://example.com:٣٤/": invalid port ":٣٤" after host');
});

test('scheme, opaque, query and fragment edges', () => {
  assert.deepEqual(parse('HTTP://EXAMPLE.COM/Path'),
    { scheme: 'http', hostname: 'EXAMPLE.COM', path: '/Path', raw_path: '/Path' });
  assert.deepEqual(parse('a+b-c.d:opaque?x=1#frag'), { scheme: 'a+b-c.d', raw_query: 'x=1', fragment: 'frag' });
  assert.deepEqual(parse('mailto:%zz'), { scheme: 'mailto' });
  assert.deepEqual(parse('http:'), { scheme: 'http' });
  assert.deepEqual(parse('http://e/p?'), { scheme: 'http', hostname: 'e', path: '/p', raw_path: '/p' });
  assert.deepEqual(parse('http://e/p??'),
    { scheme: 'http', hostname: 'e', path: '/p', raw_path: '/p', raw_query: '?' });
  assert.deepEqual(parse('?q'), { raw_query: 'q' });
  assert.deepEqual(parse('#f'), { fragment: 'f' });
  assert.deepEqual(parse('#'), {});
  assert.deepEqual(parse('?'), {});
  assert.deepEqual(parse('http://e/?%zz'),
    { scheme: 'http', hostname: 'e', path: '/', raw_path: '/', raw_query: '%zz' });
  assert.deepEqual(parse('http://e/#a%20b'),
    { scheme: 'http', hostname: 'e', path: '/', raw_path: '/', fragment: 'a b' });
});

test('relative references, authorities and the asterisk', () => {
  assert.deepEqual(parse('a/b:c'), { path: 'a/b:c', raw_path: 'a/b:c' });
  assert.deepEqual(parse('./a:b'), { path: './a:b', raw_path: './a:b' });
  assert.deepEqual(parse('//example.com/path'), { hostname: 'example.com', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('///path'), { path: '///path', raw_path: '///path' });
  assert.deepEqual(parse('http:///path'), { scheme: 'http', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('http:////example.com/path'),
    { scheme: 'http', path: '//example.com/path', raw_path: '//example.com/path' });
  assert.deepEqual(parse('//'), {});
  assert.deepEqual(parse('*'), { path: '*', raw_path: '*' });
  assert.deepEqual(parse('*#f'), { path: '*', raw_path: '*', fragment: 'f' });
  assert.equal(valid(' '), true);
  assert.deepEqual(parse(' '), { path: ' ', raw_path: ' ' });
  parseError(':foo', 'uri.parse: parse ":foo": missing protocol scheme');
  parseError('1http://x', 'uri.parse: parse "1http://x": first path segment in URL cannot contain colon');
  parseError('a_b:c', 'uri.parse: parse "a_b:c": first path segment in URL cannot contain colon');
});

test('raw_path is RawPath when Parse set it and the path when it did not', () => {
  const at = (p) => parse(`http://e${p}`);
  assert.deepEqual(at('/a%20b'), { scheme: 'http', hostname: 'e', path: '/a b', raw_path: '/a b' });
  assert.deepEqual(at('/a b'), { scheme: 'http', hostname: 'e', path: '/a b', raw_path: '/a b' });
  assert.deepEqual(at('/a%3Fb'), { scheme: 'http', hostname: 'e', path: '/a?b', raw_path: '/a?b' });
  assert.deepEqual(at('/café'), { scheme: 'http', hostname: 'e', path: '/café', raw_path: '/café' });
  assert.deepEqual(at('/caf%C3%A9'), { scheme: 'http', hostname: 'e', path: '/café', raw_path: '/café' });
  assert.deepEqual(at('/caf%c3%a9'), { scheme: 'http', hostname: 'e', path: '/café', raw_path: '/caf%c3%a9' });
  assert.deepEqual(at('/a%41b'), { scheme: 'http', hostname: 'e', path: '/aAb', raw_path: '/a%41b' });
  assert.deepEqual(at('/a%2fb'), { scheme: 'http', hostname: 'e', path: '/a/b', raw_path: '/a%2fb' });
  assert.deepEqual(at('/%FF'), { scheme: 'http', hostname: 'e', path: '/\ufffd', raw_path: '/\ufffd' });
  assert.deepEqual(at('/%ff'), { scheme: 'http', hostname: 'e', path: '/\ufffd', raw_path: '/%ff' });
});

test('userinfo is checked and dropped, the host checked before it', () => {
  assert.deepEqual(parse('http://user:pass@example.com/'),
    { scheme: 'http', hostname: 'example.com', path: '/', raw_path: '/' });
  assert.deepEqual(parse('http://user:p@ss@example.com/'),
    { scheme: 'http', hostname: 'example.com', path: '/', raw_path: '/' });
  parseError('http://%zz@example.com/', 'uri.parse: parse "http://%zz@example.com/": invalid URL escape "%zz"');
  parseError('http://usér@example.com/', 'uri.parse: parse "http://usér@example.com/": net/url: invalid userinfo');
  parseError('http://a<b@exa%6dple.com/',
    'uri.parse: parse "http://a<b@exa%6dple.com/": invalid URL escape "%6d"');
});

test('host and port: colons, escapes and invalid characters', () => {
  assert.deepEqual(parse('http://example.com:/'),
    { scheme: 'http', hostname: 'example.com', path: '/', raw_path: '/' });
  assert.deepEqual(parse('http://:8080/'), { scheme: 'http', port: '8080', path: '/', raw_path: '/' });
  assert.deepEqual(parse('postgres://a:1,b:2/db'),
    { scheme: 'postgres', hostname: 'a:1,b', port: '2', path: '/db', raw_path: '/db' });
  parseError('http://a:1,b:2/', 'uri.parse: parse "http://a:1,b:2/": invalid port ":1,b:2" after host');
  parseError('//a:b:c/', 'uri.parse: parse "//a:b:c/": invalid port ":c" after host');
  parseError('http://exa%63mple.com/', 'uri.parse: parse "http://exa%63mple.com/": invalid URL escape "%63"');
  assert.deepEqual(parse('http://caf%C3%A9.com/'),
    { scheme: 'http', hostname: 'café.com', path: '/', raw_path: '/' });
  assert.deepEqual(parse('http://foo%25bar/'), { scheme: 'http', hostname: 'foo%bar', path: '/', raw_path: '/' });
  parseError('http://foo bar/', 'uri.parse: parse "http://foo bar/": invalid character " " in host name');
  parseError('http://foo\\bar/', 'uri.parse: parse "http://foo\\\\bar/": invalid character "\\\\" in host name');
  assert.deepEqual(parse('http://foo<bar>/'), { scheme: 'http', hostname: 'foo<bar>', path: '/', raw_path: '/' });
  parseError('http://exa%6dple.com:abc/',
    'uri.parse: parse "http://exa%6dple.com:abc/": invalid port ":abc" after host');
});

test('IP-literal hosts go through netip.ParseAddr', () => {
  assert.deepEqual(parse('http://[fe80::1%25en0]:80/'),
    { scheme: 'http', hostname: 'fe80::1%en0', port: '80', path: '/', raw_path: '/' });
  assert.deepEqual(parse('http://[::ffff:1.2.3.4]/'),
    { scheme: 'http', hostname: '::ffff:1.2.3.4', path: '/', raw_path: '/' });
  assert.deepEqual(parse('http://[fe80::1%25en%20x]/'),
    { scheme: 'http', hostname: 'fe80::1%en x', path: '/', raw_path: '/' });
  parseError('http://a[b/', 'uri.parse: parse "http://a[b/": invalid IP-literal');
  parseError('http://[::1/', "uri.parse: parse \"http://[::1/\": missing ']' in host");
  parseError('http://[::1]x/', 'uri.parse: parse "http://[::1]x/": invalid port "x" after host');
  parseError('http://[1.2.3.4]/', 'uri.parse: parse "http://[1.2.3.4]/": invalid IP-literal');
  parseError('http://[notip]/',
    'uri.parse: parse "http://[notip]/": invalid host: ParseAddr("notip"): unable to parse IP');
  parseError('http://[]/', 'uri.parse: parse "http://[]/": invalid host: ParseAddr(""): unable to parse IP');
  parseError('http://[1::2::3]/',
    'uri.parse: parse "http://[1::2::3]/": invalid host: ParseAddr("1::2::3"): multiple :: in address (at ":3")');
  parseError('http://[fe80::1%25]/',
    'uri.parse: parse "http://[fe80::1%25]/": invalid host: ParseAddr("fe80::1%"): zone must be a non-empty string');
});

test('control characters, bad escapes and which URL the error quotes', () => {
  parseError('http://e/\n', 'uri.parse: parse "http://e/\\n": net/url: invalid control character in URL');
  parseError('http://e/\x7f#frag', 'uri.parse: parse "http://e/\\x7f": net/url: invalid control character in URL');
  assert.deepEqual(parse('http://e/#\n'),
    { scheme: 'http', hostname: 'e', path: '/', raw_path: '/', fragment: '\n' });
  assert.equal(valid('#\x00'), true);
  assert.equal(valid('\u0085'), true);
  parseError('http://e/%zz#frag', 'uri.parse: parse "http://e/%zz": invalid URL escape "%zz"');
  parseError('http://e/#%zz', 'uri.parse: parse "http://e/#%zz": invalid URL escape "%zz"');
  parseError('http://e/%2', 'uri.parse: parse "http://e/%2": invalid URL escape "%2"');
  parseError('http://e/%', 'uri.parse: parse "http://e/%": invalid URL escape "%"');
  parseError('http://e/%aé', 'uri.parse: parse "http://e/%aé": invalid URL escape "%a\\xc3"');
});

test('a non-string operand is a builtin error, undefined without strict', () => {
  assert.equal(run('x := uri.parse(input.missing)', ''), '[]');
  assert.equal(rego({ query: 'x := uri.parse(input.u)', input: '{"u":1}' }), '[]');
  assert.equal(rego({ query: 'x := uri.is_valid(input.u)', input: '{"u":1}' }), '[]');
  for (const name of ['uri.parse', 'uri.is_valid']) {
    assert.throws(() => rego({ query: `x := ${name}(input.u)`, input: '{"u":1}', strict: true }), (err) => {
      assert.deepEqual([err.name, err.code, err.message],
        ['RegoError', 'eval_type_error', `${name}: operand 1 must be string but got number`]);
      return true;
    });
  }
  assert.equal(run('x := uri.parse(input.u)', 'http://[invalid'), '[]');
});
