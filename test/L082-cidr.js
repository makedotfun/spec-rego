import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const val = (q, strict = false) => JSON.parse(rego({ query: `x := ${q}`, strict }))[0].bindings.x;
const err = (q, input = '"a"') => {
  try { rego({ query: `x := ${q}`, strict: true, input }); } catch (e) { return [e.code, e.message]; }
  return null;
};

test('cidr_is_valid follows Go ParseCIDR', () => {
  assert.equal(val('net.cidr_is_valid("192.168.1.0/24")'), true);
  assert.equal(val('net.cidr_is_valid("2002::1234:abcd:ffff:c0a8:101/64")'), true);
  assert.equal(val('net.cidr_is_valid("192.168.1.2")'), false);
  assert.equal(val('net.cidr_is_valid("")'), false);
  assert.equal(val('net.cidr_is_valid("10.0.0.0/33")'), false);
  assert.equal(val('net.cidr_is_valid("::/129")'), false);
  assert.equal(val('net.cidr_is_valid("010.0.0.0/8")'), false);
  assert.equal(val('net.cidr_is_valid("10.0.0.0/08")'), true);
  assert.equal(val('net.cidr_is_valid("fe80::1%eth0/64")'), false);
  assert.equal(val('net.cidr_is_valid("1:2:3:4:5:6:7::/64")'), true);
  assert.equal(val('net.cidr_is_valid("1:2:3:4:5:6:7:8::/64")'), false);
  assert.equal(val('net.cidr_is_valid("::ffff:10.0.0.0/120")'), true);
});

test('cidr_contains subnets, bare IPs, families, host bits', () => {
  assert.equal(val('net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")'), true);
  assert.equal(val('net.cidr_contains("172.17.0.0/24", "172.17.0.0/16")'), false);
  assert.equal(val('net.cidr_contains("10.1.2.0/24", "10.1.2.3")'), true);
  assert.equal(val('net.cidr_contains("::/0", "1.2.3.4")'), false);
  assert.equal(val('net.cidr_contains("0.0.0.0/0", "::/80")'), false);
  assert.equal(val('net.cidr_contains("10.1.2.3/24", "10.1.0.0/16")'), false);
  assert.equal(val('net.cidr_contains("2001:4860:4860::8888/32", "2001:4860:4860:1234::8888/40")'), true);
});

test('cidr_intersects masks host bits first', () => {
  assert.equal(val('net.cidr_intersects("10.1.2.3/24", "10.1.0.0/16")'), true);
  assert.equal(val('net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), false);
  assert.equal(val('net.cidr_intersects("0.0.0.0/0", "::/0")'), false);
  assert.equal(val('net.cidr_intersects("172.27.0.0/12", "172.16.0.0/12")'), true);
});

test('errors in OPA words', () => {
  assert.deepEqual(err('net.cidr_contains("10.1.2.3", "10.1.2.3")'),
    ['eval_builtin_error', 'net.cidr_contains: invalid CIDR address: 10.1.2.3']);
  assert.deepEqual(err('net.cidr_contains("10.0.0.0/8", "not-a-cidr")'),
    ['eval_builtin_error', 'net.cidr_contains: invalid CIDR address: not-a-cidr']);
  assert.deepEqual(err('net.cidr_intersects("10.1.2.0/24", "::1")'),
    ['eval_builtin_error', 'net.cidr_intersects: invalid CIDR address: ::1']);
  assert.deepEqual(err('net.cidr_contains(input, "10.0.0.0/8")', '1'),
    ['eval_type_error', 'net.cidr_contains: operand 1 must be string but got number']);
  assert.deepEqual(err('net.cidr_contains("10.0.0.0/8", input)', 'true'),
    ['eval_type_error', 'net.cidr_contains: operand 2 must be string but got boolean']);
  assert.deepEqual(err('net.cidr_is_valid(input)', '1'),
    ['eval_type_error', 'net.cidr_is_valid: operand 1 must be string but got number']);
});

test('non-strict builtin error is undefined, not a throw', () => {
  assert.deepEqual(JSON.parse(rego({ query: 'x := net.cidr_contains("bad", "10.0.0.0/8")', strict: false })), []);
});
