// L095-annotations: the YAML reader (a port of go.yaml.in/yaml/v3 v3.0.6's scanner, parser, resolver and decoder), the
// Go URL parser and the JSON round trip, in their own terms.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readAnnotations } from '../src/compiler/annotations/record.js';
import { parseUrl } from '../src/compiler/annotations/url.js';
import { formatG, formatJsonFloat } from '../src/compiler/annotations/value-text.js';
import { roundTrip } from '../src/compiler/annotations/json-marshal.js';

const read = (text) => readAnnotations(text);

test('a record has every field, empty by default', () => {
  const a = read('title: T');
  assert.equal(a.title, 'T');
  assert.deepEqual([a.scope, a.description, a.entrypoint, a.organizations, a.schemas], ['', '', false, [], []]);
});

test('YAML errors refuse the block', () => {
  for (const text of ['title: [a', 'title: "a', 'a: b: c', '- a', 'title: a\ntitle: b', 'title: *x', 'title: !!int x', '%YAML 9\n---\na: b', 'title: {a: b}', 'title\n']) {
    assert.equal(read(text), null, text);
  }
});

test('plain scalars resolve as YAML 1.1 scalars do in yaml.v3', () => {
  const custom = (v) => read(`custom:\n  k: ${v}`).custom.strmap[0][1];
  assert.deepEqual(custom('0x1F'), { int: 31n });
  assert.deepEqual(custom('0o17'), { int: 15n });
  assert.deepEqual(custom('0b11'), { int: 3n });
  assert.deepEqual(custom('1_000'), { int: 1000n });
  assert.deepEqual(custom('+1'), { int: 1n });
  assert.deepEqual(custom('1.5'), { float: 1.5 });
  assert.deepEqual(custom('.5'), { float: 0.5 });
  assert.deepEqual(custom('1e3'), { float: 1000 });
  assert.equal(custom('1e400'), '1e400');
  assert.equal(custom('yes'), 'yes');
  assert.equal(custom('~'), null);
  assert.equal(custom('True'), true);
  assert.equal(custom('"1"'), '1');
});

test('flow collections, anchors, merge keys, block scalars', () => {
  const custom = (text) => read(`custom:\n${text}`).custom.strmap;
  assert.deepEqual(custom('  a: [1, {b: c}]\n').map(([k]) => k), ['a']);
  assert.equal(custom('  a: &x v\n  b: *x\n')[1][1], 'v');
  assert.equal(custom('  <<: {a: 1}\n  b: 2\n').length, 2);
  assert.equal(custom('  a: |-\n    x\n    y\n')[0][1], 'x\ny');
  assert.equal(custom('  a: >\n    x\n    y\n')[0][1], 'x y\n');
});

test('Go number text', () => {
  assert.equal(formatG(1e21), '1e+21');
  assert.equal(formatG(100000), '100000');
  assert.equal(formatG(1000000), '1e+06');
  assert.equal(formatG(1e-5), '1e-05');
  assert.equal(formatG(0.0001), '0.0001');
  assert.equal(formatG(-2.5), '-2.5');
  assert.equal(formatJsonFloat(1e21), '1e+21');
  assert.equal(formatJsonFloat(1000000), '1000000');
  assert.equal(formatJsonFloat(1e-7), '1e-7');
  assert.equal(formatJsonFloat(1e-6), '0.000001');
});

test('Go url.Parse then String', () => {
  assert.equal(parseUrl('https://example.com/a b'), 'https://example.com/a%20b');
  assert.equal(parseUrl('HTTP://Ex.COM/%7Efoo'), 'http://Ex.COM/%7Efoo');
  assert.equal(parseUrl('mailto:a@b.c'), 'mailto:a@b.c');
  assert.equal(parseUrl('../rel'), '../rel');
  assert.equal(parseUrl(':bad'), null);
  assert.equal(parseUrl('http://x/%zz'), null);
  assert.equal(parseUrl('http://[::1]:80/p?q=1#f'), 'http://[::1]:80/p?q=1#f');
});

test('the JSON round trip of a map with non-string keys', () => {
  const map = (...pairs) => ({ anymap: pairs });
  assert.deepEqual(roundTrip(map([{ int: 1n }, 'a'], [{ time: '2001-01-01T00:00:00Z' }, 'b'])), { strmap: [['1', 'a'], ['2001-01-01T00:00:00Z', 'b']] });
  assert.throws(() => roundTrip(map([{ float: 1.5 }, 'a'])), /object member name must be a string after offset 2$/);
  assert.throws(() => roundTrip(map([{ int: 1n }, map([{ float: 2.5 }, 1])])), /string within "\/1" after offset 7$/);
  assert.throws(() => roundTrip(map([{ float: Infinity }, 1])), /unsupported value: \+Inf$/);
});

test('brackets allow one IPv6 address with optional nonempty zone and dotted tail', () => {
  for (const h of ['[bad]', '[127.0.0.1]', 'a[b]', '[[::]]', '[::%25]', '[1::2::3]', '[::ffff:01.2.3.4]',
    '[::ffff:256.2.3.4]', '[1:2:3:4:5:6:7::8]', '[1:2:3:4:5:6:7]']) {
    assert.equal(parseUrl(`http://${h}`), null, h);
  }
  for (const h of ['[::]', '[::1]:80', '[fe80::1%25en0]', '[::ffff:10.1.2.3]', '[a:B:c:d:e:f:1:2]']) {
    assert.equal(parseUrl(`http://${h}`), `http://${h}`);
  }
});

test('HTTP and HTTPS require a single port separator outside brackets', () => {
  for (const scheme of ['http', 'HTTPS']) assert.equal(parseUrl(`${scheme}://a:b:1`), null);
  assert.equal(parseUrl('postgres://a:80,b:81'), 'postgres://a:80,b:81');
});

test('the YAML timestamp layouts keep their own zone rules and normalize offset minutes', () => {
  const scalar = (s) => read(`custom: {t: ${s}}`)?.custom.strmap[0][1];
  for (const raw of ['2000-1-1T1:2:3', '2000-1-1 1:2:3Z', '2000-1-1t1:2:3+01:61']) {
    assert.equal(scalar(raw), raw);
    assert.equal(scalar('!!timestamp ' + raw), undefined);
  }
  assert.deepEqual(scalar('2000-1-1T1:2:3+00:60'), { time: '2000-01-01T01:02:03+01:00' });
  assert.deepEqual(scalar('2000-1-1t1:2:3-05:60'), { time: '2000-01-01T01:02:03-06:00' });
  assert.deepEqual(scalar('2000-1-1 1:2:3'), { time: '2000-01-01T01:02:03Z' });
});
