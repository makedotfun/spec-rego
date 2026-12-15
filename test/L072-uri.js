// L072-uri: uri.parse, uri.is_valid (Go's net/url) (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's,
// which reads the string with Go's url.Parse: empty components are omitted, userinfo and an opaque part are
// dropped, and a failure carries Go's message. uri.is_valid also wants a scheme: a URI, not a reference.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query, opts = {}) => JSON.parse(rego({ query, ...opts })).map((row) => row.bindings?.x);
const parse = (s) => bound(`x := uri.parse(${JSON.stringify(s)})`)[0];
const valid = (s) => bound(`x := uri.is_valid(${JSON.stringify(s)})`)[0];

function parseError(s, message) {
  assert.throws(
    () => rego({ query: `x := uri.parse(${JSON.stringify(s)})`, strict: true }),
    (err) => err.code === 'eval_builtin_error' && err.message === message,
    s,
  );
  assert.equal(valid(s), false, s);
}

test('uri.parse of a full URL, and empty components omitted', () => {
  assert.deepEqual(parse('https://example.com:8080/api?q=1#top'), {
    scheme: 'https', hostname: 'example.com', port: '8080', path: '/api', raw_path: '/api',
    raw_query: 'q=1', fragment: 'top',
  });
  assert.deepEqual(parse('https://example.com/api'), {
    scheme: 'https', hostname: 'example.com', path: '/api', raw_path: '/api',
  });
  assert.deepEqual(parse('https://example.com?q=1#frag'), {
    scheme: 'https', hostname: 'example.com', raw_query: 'q=1', fragment: 'frag',
  });
  assert.deepEqual(parse(''), {});
  assert.deepEqual(parse('https://example.com'), { scheme: 'https', hostname: 'example.com' });
  assert.deepEqual(parse('https://example.com/'), {
    scheme: 'https', hostname: 'example.com', path: '/', raw_path: '/',
  });
  assert.deepEqual(parse('http://[::1]:8080/path'), {
    scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path',
  });
  // A trailing ? or # forces nothing into the answer: the component is still empty, so still omitted.
  assert.deepEqual(parse('https://e/p?'), { scheme: 'https', hostname: 'e', path: '/p', raw_path: '/p' });
  assert.deepEqual(parse('https://e/p#'), { scheme: 'https', hostname: 'e', path: '/p', raw_path: '/p' });
  assert.deepEqual(parse('https://e/?q=1?2'), {
    scheme: 'https', hostname: 'e', path: '/', raw_path: '/', raw_query: 'q=1?2',
  });
});

test('scheme: lower-cased, its alphabet, and what is no scheme', () => {
  assert.deepEqual(parse('HTTPS://Example.COM/Path'), {
    scheme: 'https', hostname: 'Example.COM', path: '/Path', raw_path: '/Path',
  });
  assert.deepEqual(parse('a+b-c.d://e/'), { scheme: 'a+b-c.d', hostname: 'e', path: '/', raw_path: '/' });
  assert.deepEqual(parse('urn:isbn:123'), { scheme: 'urn' });
  assert.deepEqual(parse('mailto:user@example.com'), { scheme: 'mailto' });
  assert.deepEqual(parse('mailto:a@b?subject=x#y'), { scheme: 'mailto', raw_query: 'subject=x', fragment: 'y' });
  assert.deepEqual(parse('http:path'), { scheme: 'http' });
  assert.deepEqual(parse('a:'), { scheme: 'a' });
  parseError(':foo', 'uri.parse: parse ":foo": missing protocol scheme');
  parseError('1http://x/', 'uri.parse: parse "1http://x/": first path segment in URL cannot contain colon');
  parseError('a b:c', 'uri.parse: parse "a b:c": first path segment in URL cannot contain colon');
  assert.deepEqual(parse('./a:b'), { path: './a:b', raw_path: './a:b' });
  assert.deepEqual(parse('a/b:c'), { path: 'a/b:c', raw_path: 'a/b:c' });
});

test('references parse too: no scheme, a network path, a bare path, *', () => {
  assert.deepEqual(parse('//example.com/path'), { hostname: 'example.com', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('/a/b?c#d'), { path: '/a/b', raw_path: '/a/b', raw_query: 'c', fragment: 'd' });
  assert.deepEqual(parse('a/b'), { path: 'a/b', raw_path: 'a/b' });
  assert.deepEqual(parse('*'), { path: '*', raw_path: '*' });
  assert.deepEqual(parse('#frag'), { fragment: 'frag' });
  assert.deepEqual(parse('?q=1'), { raw_query: 'q=1' });
  assert.deepEqual(parse('http:///path'), { scheme: 'http', path: '/path', raw_path: '/path' });
  assert.deepEqual(parse('http:/path'), { scheme: 'http', path: '/path', raw_path: '/path' });
});

test('uri.is_valid wants a scheme as well as a parse', () => {
  for (const s of ['https://example.com/path?q=1', 'mailto:user@example.com', 'a:', 'https://', 'urn:isbn:1']) {
    assert.equal(valid(s), true, s);
  }
  for (const s of ['', '/path', '//example.com/path', 'example.com/path', '*', '#frag', '?q=1', 'a/b']) {
    assert.equal(valid(s), false, s);
  }
  assert.equal(valid('http://[invalid'), false);
  // Go is permissive where RFC 3986 is not: a space in a path, unchecked escapes in a query or an opaque part.
  assert.equal(valid('https://e/a b'), true);
  assert.equal(valid('https://e/?q=%zz'), true);
  assert.equal(valid('mailto:%zz'), true);
  assert.equal(valid('https://e/%zz'), false);
});

test('path decoding and raw_path: pchar escapes written out, the rest kept as written', () => {
  assert.deepEqual(parse('https://example.com/path%2Fwith%2Fslashes'), {
    scheme: 'https', hostname: 'example.com', path: '/path/with/slashes', raw_path: '/path%2Fwith%2Fslashes',
  });
  assert.equal(parse('https://e/a%2fb').raw_path, '/a%2fb');
  for (const [esc, ch] of [['%21', '!'], ['%27', "'"], ['%2A', '*'], ['%28', '('], ['%29', ')'], ['%41', 'A'],
    ['%7e', '~'], ['%3a', ':'], ['%40', '@'], ['%24', '$'], ['%26', '&'], ['%2b', '+'], ['%2c', ','],
    ['%3b', ';'], ['%3d', '=']]) {
    const got = parse(`https://e/a${esc}b`);
    assert.equal(got.path, `/a${ch}b`, esc);
    assert.equal(got.raw_path, `/a${ch}b`, esc);
  }
  for (const esc of ['%2f', '%3f', '%23', '%25', '%5b', '%5d', '%5c', '%20', '%00']) {
    assert.equal(parse(`https://e/a${esc}b`).raw_path, `/a${esc}b`, esc);
  }
  assert.equal(parse('https://e/%c3%a9').path, '/é');
  assert.equal(parse('https://e/%c3%a9').raw_path, '/%c3%a9');
  assert.equal(parse('https://e/café').raw_path, '/caf%C3%A9');
  assert.equal(parse('https://e/a b').raw_path, '/a%20b');
  assert.equal(parse('https://e/[x]').raw_path, '/[x]');
  assert.equal(parse('https://e/a b[c]').raw_path, '/a%20b%5Bc%5D');
  assert.equal(parse('https://e/%00x').path, '/\0x');
  // Bytes that are no UTF-8 read as U+FFFD, one per byte, as Go's JSON writing has it.
  assert.equal(parse('https://e/%ff').path, '/�');
  assert.equal(parse('https://e/%ed%a0%80').path, '/���');
  assert.equal(parse('https://e/%c0%80').path, '/��');
});

test('bad escapes in path, fragment and userinfo, in Go\u2019s words', () => {
  parseError('https://e/%zz', 'uri.parse: parse "https://e/%zz": invalid URL escape "%zz"');
  parseError('https://e/%2', 'uri.parse: parse "https://e/%2": invalid URL escape "%2"');
  parseError('https://e/%', 'uri.parse: parse "https://e/%": invalid URL escape "%"');
  parseError('https://e/p#%zz', 'uri.parse: parse "https://e/p#%zz": invalid URL escape "%zz"');
  assert.equal(parse('https://e/p#frag%20x').fragment, 'frag x');
  assert.equal(parse('https://e/p##x').fragment, '#x');
  parseError('http://user%zz@example.com/', 'uri.parse: parse "http://user%zz@example.com/": invalid URL escape "%zz"');
  // A failure before the fragment names the URL without it.
  parseError('http://[invalid#frag', 'uri.parse: parse "http://[invalid": missing \']\' in host');
});

test('userinfo is dropped, but a bad one is an error, after the host is checked', () => {
  assert.deepEqual(parse('https://user:pass@example.com/'), {
    scheme: 'https', hostname: 'example.com', path: '/', raw_path: '/',
  });
  assert.equal(parse('http://a@b@example.com/').hostname, 'example.com');
  assert.equal(parse('http://user%41:pa%3ass@example.com/').hostname, 'example.com');
  parseError('http://a<b@example.com/', 'uri.parse: parse "http://a<b@example.com/": net/url: invalid userinfo');
  parseError('http://user name@example.com/', 'uri.parse: parse "http://user name@example.com/": net/url: invalid userinfo');
  parseError('http://éser@example.com/', 'uri.parse: parse "http://éser@example.com/": net/url: invalid userinfo');
  parseError('http://a<b@[invalid/', 'uri.parse: parse "http://a<b@[invalid/": missing \']\' in host');
});

test('host escapes and host characters', () => {
  parseError('http://exa%6dple.com/', 'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"');
  assert.equal(parse('http://%c3%a9.com/').hostname, 'é.com');
  assert.equal(parse('http://é.com/').hostname, 'é.com');
  assert.equal(parse('http://example%25.com/').hostname, 'example%.com');
  assert.equal(parse('http://foo]bar/').hostname, 'foo]bar');
  assert.equal(parse('http://foo"bar/').hostname, 'foo"bar');
  assert.equal(parse('http://foo<bar>/').hostname, 'foo<bar>');
  parseError('http://bad host/', 'uri.parse: parse "http://bad host/": invalid character " " in host name');
  parseError('http://foo\\bar/', 'uri.parse: parse "http://foo\\\\bar/": invalid character "\\\\" in host name');
  parseError('http://foo^bar/', 'uri.parse: parse "http://foo^bar/": invalid character "^" in host name');
});

test('ports: digits or nothing, colons strict but for postgres', () => {
  assert.equal(parse('http://example.com:080/').port, '080');
  assert.equal(parse('http://example.com:99999999999999999999/').port, '99999999999999999999');
  assert.deepEqual(parse('http://example.com:/p'), {
    scheme: 'http', hostname: 'example.com', path: '/p', raw_path: '/p',
  });
  assert.deepEqual(parse('http://:8080/p'), { scheme: 'http', port: '8080', path: '/p', raw_path: '/p' });
  parseError('http://example.com:80a/', 'uri.parse: parse "http://example.com:80a/": invalid port ":80a" after host');
  parseError('http://example.com:٣٤/', 'uri.parse: parse "http://example.com:٣٤/": invalid port ":٣٤" after host');
  parseError('http://a:1,b:2/', 'uri.parse: parse "http://a:1,b:2/": invalid port ":1,b:2" after host');
  parseError('ftp://a:b:c/', 'uri.parse: parse "ftp://a:b:c/": invalid port ":b:c" after host');
  assert.deepEqual(parse('postgres://a:1,b:2/db'), {
    scheme: 'postgres', hostname: 'a:1,b', port: '2', path: '/db', raw_path: '/db',
  });
  parseError('postgresql://a:1,b/', 'uri.parse: parse "postgresql://a:1,b/": invalid port ":1,b" after host');
});

test('bracketed hosts must hold an IPv6 address, zone and all', () => {
  assert.equal(parse('http://[::ffff:1.2.3.4]:80/').hostname, '::ffff:1.2.3.4');
  assert.equal(parse('http://[fe80::1%25en0]/').hostname, 'fe80::1%en0');
  assert.equal(parse('http://[fe80::1%25a%20b]/').hostname, 'fe80::1%a b');
  assert.equal(parse('http://[1:2:3:4:5:6:1.2.3.4]/').hostname, '1:2:3:4:5:6:1.2.3.4');
  parseError('http://[1.2.3.4]/', 'uri.parse: parse "http://[1.2.3.4]/": invalid IP-literal');
  parseError('http://foo[::1]/', 'uri.parse: parse "http://foo[::1]/": invalid IP-literal');
  parseError('http://[::1', 'uri.parse: parse "http://[::1": missing \']\' in host');
  parseError('http://[::1]x/', 'uri.parse: parse "http://[::1]x/": invalid port "x" after host');
  parseError('http://[fe80::1%en0]/', 'uri.parse: parse "http://[fe80::1%en0]/": invalid URL escape "%en"');
  parseError('http://[fe80::1%25a%2fb]/', 'uri.parse: parse "http://[fe80::1%25a%2fb]/": invalid URL escape "%2f"');
  parseError('http://[foo]/', 'uri.parse: parse "http://[foo]/": invalid host: ParseAddr("foo"): unable to parse IP');
  parseError('http://[]/', 'uri.parse: parse "http://[]/": invalid host: ParseAddr(""): unable to parse IP');
  parseError('http://[v1.x]/',
    'uri.parse: parse "http://[v1.x]/": invalid host: ParseAddr("v1.x"): unexpected character (at "v1.x")');
  parseError('http://[1::2::3]/',
    'uri.parse: parse "http://[1::2::3]/": invalid host: ParseAddr("1::2::3"): multiple :: in address (at ":3")');
  parseError('http://[12345::]/',
    'uri.parse: parse "http://[12345::]/": invalid host: ParseAddr("12345::"): each group must have 4 or less digits (at "12345::")');
  parseError('http://[::ffff:1.2.3.256]/',
    'uri.parse: parse "http://[::ffff:1.2.3.256]/": invalid host: ParseAddr("::ffff:1.2.3.256"): IPv4 field has value >255');
  parseError('http://[::ffff:01.2.3.4]/',
    'uri.parse: parse "http://[::ffff:01.2.3.4]/": invalid host: ParseAddr("::ffff:01.2.3.4"): IPv4 field has octet with leading zero');
  parseError('http://[1:2:3:4:5:6:7:1.2.3.4]/',
    'uri.parse: parse "http://[1:2:3:4:5:6:7:1.2.3.4]/": invalid host: ParseAddr("1:2:3:4:5:6:7:1.2.3.4"): ' +
    'embedded IPv4 address must replace the final 2 fields of the address (at "1.2.3.4")');
  parseError('http://[fe80::1%25]/',
    'uri.parse: parse "http://[fe80::1%25]/": invalid host: ParseAddr("fe80::1%"): zone must be a non-empty string');
});

test('control characters are refused before the fragment, not in it', () => {
  parseError('https://e/p\u0001x', 'uri.parse: parse "https://e/p\\x01x": net/url: invalid control character in URL');
  parseError('https://e/\u007f', 'uri.parse: parse "https://e/\\x7f": net/url: invalid control character in URL');
  assert.equal(parse('https://e/p#\u0001x').fragment, '\u0001x');
});

test('operand types, and strict against undefined', () => {
  for (const [query, input, message] of [
    ['x := uri.parse(input)', '1', 'uri.parse: operand 1 must be string but got number'],
    ['x := uri.parse(input)', 'null', 'uri.parse: operand 1 must be string but got null'],
    ['x := uri.is_valid(input)', 'true', 'uri.is_valid: operand 1 must be string but got boolean'],
  ]) {
    assert.throws(
      () => rego({ query, input, strict: true }),
      (err) => err.code === 'eval_type_error' && err.message === message,
      query,
    );
    assert.deepEqual(bound(query, { input }), [], query);
  }
  // A parse failure is undefined when not strict, and is_valid answers false either way.
  assert.deepEqual(bound('x := uri.parse("http://[invalid")'), []);
  assert.deepEqual(bound('x := uri.is_valid("http://[invalid")', { strict: true }), [false]);
});
