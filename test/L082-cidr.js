// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects (DESIGN.md "Leaves").
// Expected outcomes are OPA v1.23.0's, Go's net.ParseCIDR and net.ParseIP underneath.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';

const value = (expr, input) => JSON.parse(rego({ query: `x := ${expr}`, input }))[0].bindings.x;
const is = (expr, expected, input) => assert.equal(value(expr, input), expected, expr);
const fails = (expr, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('the examples', () => {
  is('net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")', true);
  is('net.cidr_contains("172.17.0.0/24", "172.17.0.0/16")', false);
  is('net.cidr_contains("2001:4860:4860::8888/32", "2001:4860:4860:1234::8888/40")', true);
  is('net.cidr_contains("10.0.0.0/8", "10.1.2.3")', true);
  is('net.cidr_contains("::/80", "::/80")', true);
  is('net.cidr_contains("::/0", "1.2.3.0/24")', false);
  is('net.cidr_contains("0.0.0.0/0", "::/80")', false);
  is('net.cidr_intersects("192.168.1.0/25", "192.168.1.64/25")', true);
  is('net.cidr_intersects("192.168.1.0/24", "192.168.2.0/24")', false);
  is('net.cidr_intersects("10.1.2.3/24", "10.1.0.0/16")', true);
  is('net.cidr_contains("10.1.2.3/24", "10.1.0.0/16")', false);
  is('net.cidr_is_valid("192.168.1.0/24")', true);
  is('net.cidr_is_valid("192.168.1.2")', false);
  is('net.cidr_is_valid("")', false);
});

test('errors are Go\'s and OPA\'s, in OPA\'s order', () => {
  fails('net.cidr_contains("10.1.2.3", "10.1.2.3")',
    'net.cidr_contains: invalid CIDR address: 10.1.2.3');
  fails('net.cidr_contains("192.168.1.0/28", "not-a-cidr")',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: not-a-cidr');
  fails('net.cidr_intersects("10.1.2.0/24", "::1")',
    'net.cidr_intersects: invalid CIDR address: ::1');
  fails('net.cidr_contains(input, "10.0.0.0/8")',
    'net.cidr_contains: operand 1 must be string but got number', '1');
  fails('net.cidr_contains("10.0.0.0/8", input)',
    'net.cidr_contains: operand 1 must be string but got number', '1');
  is('net.cidr_is_valid(input)', false, '1');
});

test('what Go accepts and refuses', () => {
  for (const s of ['1.2.3.4/024', '::ffff:1.2.3.4/120', '1:2:3:4:5:6:1.2.3.4/64', 'ABCD::ef01/16']) {
    is(`net.cidr_is_valid("${s}")`, true);
  }
  for (const s of ['1.2.3.4/33', '::1/129', '01.2.3.4/24', 'fe80::1%eth0/64', '12345::/16',
    '1::2::3/64', '1:2:3:4:5:6:7:8:9/64', '::ffff:01.2.3.4/120', '1.2.3.4/+24']) {
    is(`net.cidr_is_valid("${s}")`, false);
  }
});

test('IPv4-mapped addresses go through their last four bytes', () => {
  is('net.cidr_contains("::ffff:1.2.3.0/120", "1.2.3.9")', true);
  is('net.cidr_contains("1.2.3.0/24", "::ffff:1.2.3.9")', true);
  is('net.cidr_contains("::ffff:0:0/96", "9.9.9.9")', true);
  is('net.cidr_contains("::/96", "::ffff:0:1")', false);
  is('net.cidr_intersects("::ffff:1.2.3.0/120", "1.2.3.128/25")', true);
});

test('the exports', () => {
  assert.deepEqual(parseCIDR('10.1.2.3/24'), { ip: [10, 1, 2, 0], bits: 24 });
  assert.equal(parseCIDR('10.1.2.3'), null);
  assert.deepEqual(parseIP('1.2.3.4').bytes, [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 1, 2, 3, 4]);
  assert.equal(parseIP('nope'), null);
});
