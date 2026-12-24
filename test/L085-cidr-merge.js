import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const ev = (q) => JSON.parse(rego({ modules: [], data: '{"n": 1, "s": "x"}', query: q, strict: true }))[0].expressions[0].value;
const merge = (list) => ev(`net.cidr_merge(${JSON.stringify(list)})`);

test('net.cidr_merge merges adjacent and contained networks', () => {
  assert.deepEqual(merge(['1.0.0.0/8', '2.0.0.0/8', '3.0.0.0/8']), ['1.0.0.0/8', '2.0.0.0/7']);
  assert.deepEqual(merge(['0.0.0.0/1', '128.0.0.0/1']), ['0.0.0.0/0']);
  assert.deepEqual(merge(['2001:db8::/33', '2001:db8:8000::/33']), ['2001:db8::/32']);
  assert.deepEqual(merge(['fe80::/64', 'fe80:0:0:1::/64']), ['fe80::/63']);
  assert.deepEqual(merge(['10.0.0.1/32', '10.0.0.2/31', '10.0.0.4/30']), ['10.0.0.1/32', '10.0.0.2/31', '10.0.0.4/30']);
});

test('a bare IPv4 address is its classful network, unmasked', () => {
  assert.deepEqual(merge(['10.0.0.5']), ['10.0.0.5/8']);
  assert.deepEqual(merge(['130.1.2.3']), ['130.1.2.3/16']);
  assert.deepEqual(merge(['192.0.2.112', '192.0.2.116/31']), ['192.0.2.0/24']);
});

test('bad elements and operands are OPA\'s errors', () => {
  const builtin = (message) => ({ code: 'eval_builtin_error', message: `net.cidr_merge: ${message}` });
  assert.throws(() => ev('net.cidr_merge(data.s)'), builtin('operand must be an array'));
  assert.throws(() => ev('net.cidr_merge([data.n])'), builtin('element must be string'));
  assert.throws(() => merge(['1.2.3.4/33']), builtin('invalid CIDR address: 1.2.3.4/33'));
  assert.throws(() => merge(['fe80::1']), builtin('IPv6 invalid: needs prefix length'));
});
