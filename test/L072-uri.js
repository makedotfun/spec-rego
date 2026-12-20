// L072-uri: uri.parse, uri.is_valid (Go's net/url). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const value = (query, options) => JSON.parse(run(query, options))[0].bindings.x;

function parseError(query, message) {
  assert.throws(() => run(query, { strict: true }), (err) => {
    assert.deepEqual([err.name, err.code, err.message], ['RegoError', 'eval_builtin_error', message]);
    return true;
  });
}

test('uri.parse reports the non-empty components', () => {
  assert.deepEqual(value('x := uri.parse("https://example.com:8080/api?q=1#top")'), {
    scheme: 'https', hostname: 'example.com', port: '8080', path: '/api',
    raw_path: '/api', raw_query: 'q=1', fragment: 'top',
  });
  assert.deepEqual(value('x := uri.parse("https://example.com?q=1#frag")'), {
    scheme: 'https', hostname: 'example.com', raw_query: 'q=1', fragment: 'frag',
  });
  assert.deepEqual(value('x := uri.parse("")'), {});
  assert.deepEqual(value('x := uri.parse("mailto:user@example.com")'), { scheme: 'mailto' });
  assert.deepEqual(value('x := uri.parse("HTTP://User:Pass@Example.COM/Path")'), {
    scheme: 'http', hostname: 'Example.COM', path: '/Path', raw_path: '/Path',
  });
  assert.deepEqual(value('x := uri.parse("//example.com/path")'), {
    hostname: 'example.com', path: '/path', raw_path: '/path',
  });
  assert.deepEqual(value('x := uri.parse("/a/b?x=1#y")'), {
    path: '/a/b', raw_path: '/a/b', raw_query: 'x=1', fragment: 'y',
  });
});

test('uri.parse decodes the path and keeps the raw form Go keeps', () => {
  assert.deepEqual(value('x := uri.parse("https://example.com/path%2Fwith%2Fslashes")'), {
    scheme: 'https', hostname: 'example.com',
    path: '/path/with/slashes', raw_path: '/path%2Fwith%2Fslashes',
  });
  assert.equal(value('x := uri.parse("https://example.com/a%21b").raw_path'), '/a!b');
  assert.equal(value('x := uri.parse("https://example.com/a%27b").raw_path'), "/a'b");
  assert.equal(value('x := uri.parse("https://example.com/%41").path'), '/A');
  assert.equal(value('x := uri.parse("https://example.com/a+b").path'), '/a+b');
});

test('uri.parse reads bracketed hosts as IP literals', () => {
  assert.deepEqual(value('x := uri.parse("http://[::1]:8080/path")'), {
    scheme: 'http', hostname: '::1', port: '8080', path: '/path', raw_path: '/path',
  });
  assert.equal(value('x := uri.parse("http://[fe80::1%25eth0]/").hostname'), 'fe80::1%eth0');
  assert.equal(value('x := uri.parse("http://foo]bar/").hostname'), 'foo]bar');
  assert.equal(value('x := uri.is_valid("http://[1.2.3.4]/")'), false);
  assert.equal(value('x := uri.is_valid("http://[example.com]/")'), false);
  assert.equal(value('x := uri.is_valid("http://[invalid")'), false);
});

test('uri.is_valid needs a scheme and a parse Go accepts', () => {
  assert.equal(value('x := uri.is_valid("https://example.com/path?q=1")'), true);
  assert.equal(value('x := uri.is_valid("mailto:user@example.com")'), true);
  assert.equal(value('x := uri.is_valid("")'), false);
  assert.equal(value('x := uri.is_valid("/path")'), false);
  assert.equal(value('x := uri.is_valid("http://exa%6dple.com/")'), false);
  assert.equal(value('x := uri.is_valid("http://a<b@example.com/")'), false);
  assert.equal(value('x := uri.is_valid("http://user name@example.com/")'), false);
  assert.equal(value('x := uri.is_valid("http://example.com:80:90/")'), false);
  assert.equal(value('x := uri.is_valid("postgres://a:1,b:2/db")'), true);
});

test('uri.parse errors carry Go\'s message, undefined without strict', () => {
  assert.equal(run('x := uri.parse("http://[invalid")'), '[]');
  parseError('x := uri.parse("http://exa%6dple.com/")',
    'uri.parse: parse "http://exa%6dple.com/": invalid URL escape "%6d"');
  parseError('x := uri.parse("http://a<b@example.com/")',
    'uri.parse: parse "http://a<b@example.com/": net/url: invalid userinfo');
  parseError('x := uri.parse("http://example.com:\\u0663\\u0664/")',
    'uri.parse: parse "http://example.com:\u0663\u0664/": invalid port ":\u0663\u0664" after host');
  parseError('x := uri.parse("http://example.com/%zz#frag")',
    'uri.parse: parse "http://example.com/%zz": invalid URL escape "%zz"');
  parseError('x := uri.parse("https://example.com/#%zz")',
    'uri.parse: parse "https://example.com/#%zz": invalid URL escape "%zz"');
  parseError('x := uri.parse(":foo")', 'uri.parse: parse ":foo": missing protocol scheme');
});

test('a non-string operand is a builtin error', () => {
  assert.throws(() => run('x := uri.parse(input.n)', { strict: true, input: '{"n":1}' }), (err) => {
    assert.deepEqual([err.name, err.code, err.message],
      ['RegoError', 'eval_type_error', 'uri.parse: operand 1 must be string but got number']);
    return true;
  });
});
