// L085-cidr-merge: net.cidr_merge (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('adjacent and contained prefixes merge, families ordered v4 first', () => {
  assert.deepEqual(bound('x := net.cidr_merge(["192.0.129.0/24", "192.0.128.0/24", "fe80::/120"])'),
    [['192.0.128.0/23', 'fe80::/120']]);
  assert.deepEqual(bound('x := net.cidr_merge(["0.0.0.0/0", "192.0.2.0/24"])'), [['0.0.0.0/0']]);
  assert.deepEqual(bound('x := net.cidr_merge([])'), [[]]);
});

test('ipv4-mapped ipv6 normalises, bare ipv4 takes its classful mask', () => {
  assert.deepEqual(bound('x := net.cidr_merge(["::ffff:10.0.0.0/104", "11.0.0.0/8"])'), [['10.0.0.0/7']]);
  assert.deepEqual(bound('x := net.cidr_merge(["192.0.128.0", "192.0.129.0"])'), [['192.0.128.0/23']]);
  assert.deepEqual(bound('x := net.cidr_merge({"10.1.2.3", "10.9.9.9"})'), [['10.0.0.0/8']]);
});

test('bare ipv6 and invalid texts are builtin errors', () => {
  assert.throws(
    () => rego({ query: 'x := net.cidr_merge(["fe80::1"])', strict: true }),
    /net\.cidr_merge: IPv6 invalid: needs prefix length/,
  );
  assert.deepEqual(bound('x := net.cidr_merge(["foo"])'), []);
});
