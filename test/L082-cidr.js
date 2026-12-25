// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

// The JSON text of `x := <expr>`'s value, or undefined when the query is undefined.
const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
// The error `x := <expr>` raises under strict builtin errors, by code and whole message.
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('cidr_is_valid accepts IPv4 and IPv6 CIDRs, host bits and all', () => {
  is('net.cidr_is_valid("192.168.1.0/24")', 'true');
  is('net.cidr_is_valid("0.0.0.0/0")', 'true');
  is('net.cidr_is_valid("255.255.255.255/32")', 'true');
  is('net.cidr_is_valid("10.1.2.3/24")', 'true');
  is('net.cidr_is_valid("2002::1234:abcd:ffff:c0a8:101/64")', 'true');
  is('net.cidr_is_valid("::/0")', 'true');
  is('net.cidr_is_valid("::1/128")', 'true');
  // Go reads the mask with dtoi: leading zeros are fine.
  is('net.cidr_is_valid("10.0.0.0/08")', 'true');
  is('net.cidr_is_valid("::ffff:10.0.0.0/120")', 'true');
});

test('cidr_is_valid rejects bare addresses, bad masks and malformed text', () => {
  is('net.cidr_is_valid("")', 'false');
  is('net.cidr_is_valid("there goes a string")', 'false');
  is('net.cidr_is_valid("192.168.1.2")', 'false');
  is('net.cidr_is_valid("::1")', 'false');
  is('net.cidr_is_valid("10.0.0.0/33")', 'false');
  is('net.cidr_is_valid("::/129")', 'false');
  is('net.cidr_is_valid("10.0.0.0/-1")', 'false');
  is('net.cidr_is_valid("10.0.0.0/")', 'false');
  is('net.cidr_is_valid("/8")', 'false');
  // Go's ParseIP strictness: leading zeros, zones, long groups.
  is('net.cidr_is_valid("010.0.0.0/8")', 'false');
  is('net.cidr_is_valid("fe80::1%eth0/64")', 'false');
  is('net.cidr_is_valid("12345::/64")', 'false');
  is('net.cidr_is_valid("1::2::3/64")', 'false');
  is('net.cidr_is_valid("::ffff:010.0.0.0/104")', 'false');
});

test('cidr_is_valid is false for a non-string, never an error', () => {
  is('net.cidr_is_valid(input)', 'false', '1');
  is('net.cidr_is_valid(input)', 'false', 'null');
  is('net.cidr_is_valid(input)', 'false', 'true');
  is('net.cidr_is_valid(input)', 'false', '["10.0.0.0/8"]');
  is('net.cidr_is_valid(input)', 'false', '{"a": 1}');
});

test('cidr_contains contains subnets and bare addresses', () => {
  is('net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")', 'true');
  is('net.cidr_contains("172.17.0.0/24", "172.17.0.0/16")', 'false');
  is('net.cidr_contains("10.0.0.0/8", "192.168.1.0/24")', 'false');
  is('net.cidr_contains("10.0.0.0/8", "10.1.1.1/32")', 'true');
  is('net.cidr_contains("10.0.0.0/8", "10.1.2.3")', 'true');
  is('net.cidr_contains("10.0.0.0/8", "192.168.1.1")', 'false');
  is('net.cidr_contains("10.1.2.0/24", "10.1.2.3")', 'true');
  is('net.cidr_contains("2001:4860:4860::8888/32", "2001:4860:4860:1234::8888/40")', 'true');
  is('net.cidr_contains("2001:db8::/32", "2001:db8:1::/48")', 'true');
  is('net.cidr_contains("2001:db8::/32", "2001:db9::/48")', 'false');
  is('net.cidr_contains("::/80", "::/96")', 'true');
  is('net.cidr_contains("::/96", "::/80")', 'false');
  is('net.cidr_contains("::/0", "::/80")', 'true');
  // Host bits are masked away on both sides.
  is('net.cidr_contains("10.1.2.3/8", "10.9.9.9")', 'true');
  is('net.cidr_contains("10.1.2.3/24", "10.1.0.0/16")', 'false');
});

test('cidr_contains never crosses families, mapped addresses count as IPv4', () => {
  is('net.cidr_contains("::/0", "1.2.3.0/24")', 'false');
  is('net.cidr_contains("::/0", "1.2.3.4")', 'false');
  is('net.cidr_contains("0.0.0.0/0", "::/80")', 'false');
  is('net.cidr_contains("0.0.0.0/0", "::1")', 'false');
  is('net.cidr_contains("10.0.0.0/8", "::ffff:10.1.2.3")', 'true');
  is('net.cidr_contains("::/0", "::ffff:1.2.3.4")', 'false');
  is('net.cidr_contains("::ffff:10.0.0.0/104", "10.1.2.3")', 'true');
  is('net.cidr_contains("::ffff:10.0.0.0/104", "10.1.0.0/24")', 'true');
  is('net.cidr_contains("::ffff:0.0.0.0/96", "1.2.3.4")', 'true');
  is('net.cidr_contains("::ffff:10.0.0.0/95", "10.1.2.3")', 'false');
});

test('cidr_contains names a malformed operand in OPA\u2019s words', () => {
  fails(
    'net.cidr_contains("10.1.2.3", "10.1.2.3")',
    'eval_builtin_error',
    'net.cidr_contains: invalid CIDR address: 10.1.2.3',
  );
  fails(
    'net.cidr_contains("::1", "::1")',
    'eval_builtin_error',
    'net.cidr_contains: invalid CIDR address: ::1',
  );
  fails(
    'net.cidr_contains("not-a-cidr", "192.168.1.67")',
    'eval_builtin_error',
    'net.cidr_contains: invalid CIDR address: not-a-cidr',
  );
  fails(
    'net.cidr_contains("192.168.1.0/28", "not-a-cidr")',
    'eval_builtin_error',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: not-a-cidr',
  );
  fails(
    'net.cidr_contains(input, "10.1.2.3")',
    'eval_type_error',
    'net.cidr_contains: operand 1 must be string but got number',
    '1',
  );
  fails(
    'net.cidr_contains("10.0.0.0/8", input)',
    'eval_type_error',
    'net.cidr_contains: operand 2 must be string but got null',
    'null',
  );
});

test('cidr_intersects overlaps within a family only', () => {
  is('net.cidr_intersects("192.168.1.0/25", "192.168.1.64/25")', 'true');
  is('net.cidr_intersects("192.168.1.0/24", "192.168.2.0/24")', 'false');
  is('net.cidr_intersects("fd1e:5bfe:8af3:9ddc::/64", "fd1e:5bfe:8af3:9ddc:1111::/72")', 'true');
  is('net.cidr_intersects("fd1e:5bfe:8af3:9ddc::/64", "2001:4860:4860::8888/32")', 'false');
  is('net.cidr_intersects("192.168.1.77/25", "192.168.1.1/25")', 'true');
  is('net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")', 'false');
  is('net.cidr_intersects("10.1.2.3/8", "::/0")', 'false');
  is('net.cidr_intersects("0.0.0.0/0", "::/0")', 'false');
  is('net.cidr_intersects("::ffff:10.0.0.0/104", "10.128.0.0/9")', 'true');
  is('net.cidr_intersects("::ffff:10.0.0.0/104", "11.0.0.0/8")', 'false');
});

test('cidr_intersects takes CIDRs only, on both sides', () => {
  fails(
    'net.cidr_intersects("10.1.2.3", "10.1.2.3")',
    'eval_builtin_error',
    'net.cidr_intersects: invalid CIDR address: 10.1.2.3',
  );
  fails(
    'net.cidr_intersects("10.1.2.0/24", "10.1.2.3")',
    'eval_builtin_error',
    'net.cidr_intersects: invalid CIDR address: 10.1.2.3',
  );
  fails(
    'net.cidr_intersects("10.1.2.0/24", "::1")',
    'eval_builtin_error',
    'net.cidr_intersects: invalid CIDR address: ::1',
  );
  fails(
    'net.cidr_intersects("not-a-cidr", "also-bad")',
    'eval_builtin_error',
    'net.cidr_intersects: invalid CIDR address: not-a-cidr',
  );
});
