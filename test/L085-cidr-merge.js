// L085-cidr-merge: net.cidr_merge (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const run = (query, opts = {}) => rego({ query, ...opts });
const bound = (query, opts) => JSON.parse(run(query, opts)).map((row) => row.bindings?.x);
const merge = (list) => bound(`x := net.cidr_merge(${JSON.stringify(list)})`)[0];
const fails = (query, opts, code, message) => assert.throws(() => run(query, opts),
  (err) => err.name === 'RegoError' && err.code === code && err.message === message);
const invalid = (text) => fails(`x := net.cidr_merge(${JSON.stringify([text])})`, { strict: true },
  'eval_builtin_error', `net.cidr_merge: invalid CIDR address: ${text}`);

test('empty, single, duplicates, contained and host bits', () => {
  assert.deepEqual(merge([]), []);
  assert.deepEqual(bound('x := net.cidr_merge(set())'), [[]]);
  assert.deepEqual(merge(['192.0.2.0/24']), ['192.0.2.0/24']);
  assert.deepEqual(merge(['192.0.2.0/24', '192.0.2.0/24']), ['192.0.2.0/24']);
  assert.deepEqual(merge(['192.0.2.128/25', '192.0.2.0/24', '192.0.2.1/32']), ['192.0.2.0/24']);
  assert.deepEqual(merge(['192.0.2.199/24']), ['192.0.2.0/24']);
  assert.deepEqual(merge(['10.20.30.40/8']), ['10.0.0.0/8']);
  assert.deepEqual(merge(['2001:db8:abcd:1234::1/32']), ['2001:db8::/32']);
  assert.deepEqual(merge(['2001:0DB8:0000:0000:0000:0000:0000:0001/128']), ['2001:db8::1/128']);
  assert.deepEqual(merge(['192.0.2.0/024']), ['192.0.2.0/24']);
});

test('adjacent, overlapping and multi-level merging', () => {
  assert.deepEqual(merge(['192.0.3.0/24', '192.0.2.0/24']), ['192.0.2.0/23']);
  assert.deepEqual(merge(['192.0.2.0/24', '192.0.4.0/24']), ['192.0.2.0/24', '192.0.4.0/24']);
  assert.deepEqual(merge(['192.0.3.0/24', '192.0.4.0/24']), ['192.0.3.0/24', '192.0.4.0/24']);
  assert.deepEqual(merge(['10.0.0.0/26', '10.0.0.64/26', '10.0.0.128/26', '10.0.0.192/26']),
    ['10.0.0.0/24']);
  assert.deepEqual(merge(['10.0.0.0/25', '10.0.0.128/26']), ['10.0.0.0/25', '10.0.0.128/26']);
  assert.deepEqual(merge(['10.0.0.128/25', '10.0.1.0/25']), ['10.0.0.128/25', '10.0.1.0/25']);
  assert.deepEqual(merge(['10.0.0.128/25', '10.0.0.64/26']), ['10.0.0.128/25', '10.0.0.64/26']);
  assert.deepEqual(merge(['2001:db8::/33', '2001:db8:8000::/33']), ['2001:db8::/32']);
  assert.deepEqual(merge(['2001:db8:1::/48', '2001:db8::/48']), ['2001:db8::/47']);
  assert.deepEqual(merge(['2001:db8:2::/48', '2001:db8::/48']), ['2001:db8:2::/48', '2001:db8::/48']);
});

test('extremes: /0, /32, /128 and the top of each space', () => {
  assert.deepEqual(merge(['0.0.0.0/0', '192.0.2.0/24']), ['0.0.0.0/0']);
  assert.deepEqual(merge(['10.0.0.0/1', '128.0.0.0/1']), ['0.0.0.0/0']);
  assert.deepEqual(merge(['192.0.2.1/32']), ['192.0.2.1/32']);
  assert.deepEqual(merge(['255.255.255.255/32', '255.255.255.254/32']), ['255.255.255.254/31']);
  assert.deepEqual(merge(['::/0', 'fe80::1/128']), ['::/0']);
  assert.deepEqual(merge(['::/1', '8000::/1']), ['::/0']);
  assert.deepEqual(merge(['::1/128', '::/128']), ['::/127']);
  assert.deepEqual(merge(['ffff:ffff:ffff:ffff:ffff:ffff:ffff:ffff/128',
    'ffff:ffff:ffff:ffff:ffff:ffff:ffff:fffe/128']),
  ['ffff:ffff:ffff:ffff:ffff:ffff:ffff:fffe/127']);
  assert.deepEqual(merge(['0.0.0.0/0', '::/0']), ['0.0.0.0/0', '::/0']);
});

test('bare addresses take the classful default mask; bare IPv6 errors', () => {
  assert.deepEqual(merge(['10.1.2.3']), ['10.0.0.0/8']);
  assert.deepEqual(merge(['127.1.2.3']), ['127.0.0.0/8']);
  assert.deepEqual(merge(['128.1.2.3']), ['128.1.0.0/16']);
  assert.deepEqual(merge(['172.16.5.4']), ['172.16.0.0/16']);
  assert.deepEqual(merge(['191.255.1.1']), ['191.255.0.0/16']);
  assert.deepEqual(merge(['192.168.1.9']), ['192.168.1.0/24']);
  assert.deepEqual(merge(['224.0.0.1']), ['224.0.0.0/24']);
  assert.deepEqual(merge(['0.1.2.3']), ['0.0.0.0/8']);
  assert.deepEqual(merge(['192.0.128.0', '192.0.129.0']), ['192.0.128.0/23']);
  fails('x := net.cidr_merge(["2001:db8::1"])', { strict: true },
    'eval_builtin_error', 'net.cidr_merge: IPv6 invalid: needs prefix length');
  assert.deepEqual(bound('x := net.cidr_merge(["2001:db8::1"])'), []);
});

test('IPv4-mapped IPv6 normalises to IPv4 at /96 and longer', () => {
  assert.deepEqual(merge(['::ffff:10.0.0.0/104']), ['10.0.0.0/8']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/104', '::ffff:11.0.0.0/104']), ['10.0.0.0/7']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/104', '11.0.0.0/8']), ['10.0.0.0/7']);
  assert.deepEqual(merge(['0:0:0:0:0:ffff:a00:0/104']), ['10.0.0.0/8']);
  assert.deepEqual(merge(['::ffff:10.1.2.3/128']), ['10.1.2.3/32']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/96']), ['0.0.0.0/0']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/97']), ['0.0.0.0/1']);
  assert.deepEqual(merge(['::ffff:192.168.1.9']), ['192.168.1.0/24']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/80']), ['::/80']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/95']), ['::fffe:0:0/95']);
  assert.deepEqual(merge(['::10.0.0.0/104']), ['::a00:0/104']);
  assert.deepEqual(merge(['::ffff:10.0.0.0/104', '::/0']), ['10.0.0.0/8', '::/0']);
});

test('IPv6 output formatting is Go\'s', () => {
  assert.deepEqual(merge(['2001:db8:0:1:1:1:1:1/128']), ['2001:db8:0:1:1:1:1:1/128']);
  assert.deepEqual(merge(['2001:db8:0:0:1:0:0:1/128']), ['2001:db8::1:0:0:1/128']);
  assert.deepEqual(merge(['2001:0:0:1:0:0:0:1/128']), ['2001:0:0:1::1/128']);
  assert.deepEqual(merge(['0:0:0:0:0:0:0:1/128']), ['::1/128']);
  assert.deepEqual(merge(['fe80:0:0:0:0:0:0:0/64']), ['fe80::/64']);
  assert.deepEqual(merge(['1:2:3:4:5:6:7:8/128']), ['1:2:3:4:5:6:7:8/128']);
});

test('set operand, mixed families and set ordering of the answer', () => {
  assert.deepEqual(bound('x := net.cidr_merge({"192.0.3.0/24", "192.0.2.0/24"})'), [['192.0.2.0/23']]);
  assert.deepEqual(merge(['fe80::/120', '192.0.2.0/24', '9.0.0.0/8', '10.0.0.0/8']),
    ['10.0.0.0/8', '192.0.2.0/24', '9.0.0.0/8', 'fe80::/120']);
  assert.deepEqual(merge(['2001:db8::/32', '192.0.2.0/24']), ['192.0.2.0/24', '2001:db8::/32']);
});

test('malformed addresses are the invalid-CIDR builtin error', () => {
  for (const text of ['foo', '', '256.0.0.0/8', '010.0.0.0/8', '1.2.3/24', '1.2.3.4.5/24',
    '10.0.0.0/33', '10.0.0.0/-1', '10.0.0.0/x', '10.0.0.0/', '10.0.0.0/24/1', '/24',
    '10.0.0.0/255.255.255.0', ' 10.0.0.0/8', '10.0.0.0/8 ', '2001:db8::/129',
    'fe80::1%eth0/64', ':::/64', '1::2::3/64', '12345::/64', '::ffff:999.0.0.0/104',
    'gggg::1', '1:2:3', '1:2:3:4:5:6:7:8:9/128', '::ffff:10.0.0.0/129']) invalid(text);
  assert.deepEqual(bound('x := net.cidr_merge(["foo"])'), []);
  // The first malformed element, in array order, is the one named; a set iterates sorted.
  fails('x := net.cidr_merge(["foo", "bar"])', { strict: true },
    'eval_builtin_error', 'net.cidr_merge: invalid CIDR address: foo');
  fails('x := net.cidr_merge({"foo", "bar"})', { strict: true },
    'eval_builtin_error', 'net.cidr_merge: invalid CIDR address: bar');
});

test('wrong operand and element types at run time', () => {
  const viaInput = (input) => ['x := net.cidr_merge(input)', { input, strict: true }];
  for (const [input, got] of [['"10.0.0.0/8"', 'string'], ['42', 'number'], ['null', 'null'],
    ['true', 'boolean'], ['{"a": 1}', 'object']]) {
    fails(...viaInput(input), 'eval_type_error',
      `net.cidr_merge: operand 1 must be one of {array, set} but got ${got}`);
  }
  for (const [input, got] of [['[1]', 'number'], ['[null]', 'null'], ['[["10.0.0.0/8"]]', 'array'],
    ['[{"a": 1}]', 'object'], ['[true]', 'boolean']]) {
    fails(...viaInput(input), 'eval_type_error',
      `net.cidr_merge: operand 1 must be array of strings but got array containing ${got}`);
  }
  fails('x := net.cidr_merge({input.a, input.b})',
    { input: '{"a": "10.0.0.0/8", "b": 1}', strict: true }, 'eval_type_error',
    'net.cidr_merge: operand 1 must be set of strings but got set containing number');
  // Element types are all checked before any address is parsed.
  fails(...viaInput('["foo", 1]'), 'eval_type_error',
    'net.cidr_merge: operand 1 must be array of strings but got array containing number');
  assert.deepEqual(bound('x := net.cidr_merge(input)', { input: '"foo"' }), []);
  assert.deepEqual(bound('x := net.cidr_merge(input)', { input: '[1]' }), []);
});
