// L084-cidr-expand: net.cidr_expand (DESIGN.md "Leaves"). Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);

test('ipv4 prefixes list every address, host bits masked', () => {
  assert.deepEqual(bound('x := net.cidr_expand("192.168.1.1/30")'), [['192.168.1.0', '192.168.1.1', '192.168.1.2', '192.168.1.3']]);
  assert.deepEqual(bound('x := net.cidr_expand("10.0.0.5/32")'), [['10.0.0.5']]);
});

test('ipv6 prefixes format as Go does', () => {
  assert.deepEqual(bound('x := net.cidr_expand("fe80::1/126")'), [['fe80::', 'fe80::1', 'fe80::2', 'fe80::3']]);
  assert.deepEqual(bound('x := net.cidr_expand("::1/128")'), [['::1']]);
});

test('invalid CIDR text is a builtin error', () => {
  assert.throws(
    () => rego({ query: 'x := net.cidr_expand("192.168.1.1/33")', strict: true }),
    /net\.cidr_expand: invalid CIDR address: 192\.168\.1\.1\/33/,
  );
  assert.deepEqual(bound('x := net.cidr_expand("192.168.01.1/24")'), []);
  assert.deepEqual(bound('x := net.cidr_expand("192.168.1.1")'), []);
});
