// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (DESIGN.md "Leaves"). Expected
// outcomes are OPA v1.23.0's (Go net.ParseCIDR / ParseIP semantics).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';

const bound = (query) => JSON.parse(rego({ query })).map((row) => row.bindings?.x);
const value = (expr) => bound(`x := ${expr}`)[0];

test('cidr_is_valid follows Go ParseCIDR', () => {
  assert.equal(value('net.cidr_is_valid("192.168.1.0/24")'), true);
  assert.equal(value('net.cidr_is_valid("2002::1234:abcd:ffff:c0a8:101/64")'), true);
  assert.equal(value('net.cidr_is_valid("0.0.0.0/0")'), true);
  assert.equal(value('net.cidr_is_valid("::/128")'), true);
  assert.equal(value('net.cidr_is_valid("10.1.2.3/32")'), true);
  assert.equal(value('net.cidr_is_valid("")'), false);
  assert.equal(value('net.cidr_is_valid("192.168.1.2")'), false);
  assert.equal(value('net.cidr_is_valid("::1")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0.0/33")'), false);
  assert.equal(value('net.cidr_is_valid("::/129")'), false);
  assert.equal(value('net.cidr_is_valid("010.0.0.0/8")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0.256/8")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0/8")'), false);
  assert.equal(value('net.cidr_is_valid("fe80::1%eth0/64")'), false);
  assert.equal(value('net.cidr_is_valid("1::2::3/64")'), false);
  assert.equal(value('net.cidr_is_valid("12345::/64")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0.0/-1")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0.0/")'), false);
});

test('cidr_contains with a subnet or a bare address', () => {
  assert.equal(value('net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")'), true);
  assert.equal(value('net.cidr_contains("172.17.0.0/24", "172.17.0.0/16")'), false);
  assert.equal(value('net.cidr_contains("10.1.2.0/24", "10.1.2.3")'), true);
  assert.equal(value('net.cidr_contains("10.1.2.0/24", "10.1.3.3")'), false);
  assert.equal(value('net.cidr_contains("2001:db8::/32", "2001:db8:1::/48")'), true);
  assert.equal(value('net.cidr_contains("::/0", "1.2.3.0/24")'), false);
  assert.equal(value('net.cidr_contains("::/0", "1.2.3.4")'), false);
  assert.equal(value('net.cidr_contains("0.0.0.0/0", "::/80")'), false);
  assert.equal(value('net.cidr_contains("10.1.2.3/24", "10.1.0.0/16")'), false);
  assert.equal(value('net.cidr_contains("10.0.0.0/8", "::ffff:10.1.2.3")'), true);
});

test('cidr_intersects drops host bits and never crosses families', () => {
  assert.equal(value('net.cidr_intersects("192.168.1.0/25", "192.168.1.64/25")'), true);
  assert.equal(value('net.cidr_intersects("192.168.1.0/24", "192.168.2.0/24")'), false);
  assert.equal(value('net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), false);
  assert.equal(value('net.cidr_intersects("10.1.2.3/8", "::/0")'), false);
  assert.equal(value('net.cidr_intersects("0.0.0.0/0", "::/0")'), false);
  assert.equal(value('net.cidr_intersects("fd00::/64", "fd00::1/128")'), true);
});

test('malformed operands are eval_builtin_error in strict mode, undefined otherwise', () => {
  assert.throws(
    () => rego({ query: 'x := net.cidr_contains("10.1.2.3", "10.1.2.3")', strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message.includes('invalid CIDR address: 10.1.2.3'),
  );
  assert.throws(
    () => rego({ query: 'x := net.cidr_intersects("10.1.2.0/24", "::1")', strict: true }),
    (e) => e.code === 'eval_builtin_error' && e.message.includes('invalid CIDR address: ::1'),
  );
  assert.deepEqual(bound('x := net.cidr_contains("nope", "10.0.0.0/8")'), []);
});

test('parseIP and parseCIDR exports', () => {
  assert.deepEqual(parseIP('10.1.2.3'), { bytes: [10, 1, 2, 3] });
  assert.equal(parseIP('::ffff:10.1.2.3').bytes.length, 16);
  assert.equal(parseIP('010.1.2.3'), null);
  assert.equal(parseIP('1:2:3:4:5:6:7:8:9'), null);
  const net = parseCIDR('10.1.2.3/24');
  assert.deepEqual(net.ip, { bytes: [10, 1, 2, 0] });
  assert.equal(net.bits, 24);
  assert.equal(net.total, 32);
  assert.equal(parseCIDR('::ffff:10.1.2.3/24').total, 32);
  assert.equal(parseCIDR('::ffff:10.1.2.3/120'), null);
});
