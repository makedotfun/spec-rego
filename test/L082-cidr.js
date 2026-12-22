import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rego } from '../src/index.js';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';

const run = (query, input) =>
  JSON.parse(rego({ query, strict: true, ...(input === undefined ? {} : { input: JSON.stringify(input) }) }))[0]
    .bindings.x;

test('net.cidr_is_valid follows Go ParseCIDR, and a non-string is simply false', () => {
  assert.equal(run('x := net.cidr_is_valid("192.168.1.0/24")'), true);
  assert.equal(run('x := net.cidr_is_valid("10.0.0.0/08")'), true);
  assert.equal(run('x := net.cidr_is_valid("::ffff:10.0.0.0/120")'), true);
  assert.equal(run('x := net.cidr_is_valid("192.168.1.2")'), false);
  assert.equal(run('x := net.cidr_is_valid("010.0.0.0/8")'), false);
  assert.equal(run('x := net.cidr_is_valid("10.0.0.0/255.0.0.0")'), false);
  assert.equal(run('x := net.cidr_is_valid("10.0.0.0/33")'), false);
  assert.equal(run('x := net.cidr_is_valid("fe80::1%eth0/64")'), false);
  assert.equal(run('x := net.cidr_is_valid("1::2::3/64")'), false);
  assert.equal(run('x := net.cidr_is_valid(input)', 5), false);
});

test('net.cidr_contains over subnets, bare addresses and the family rule', () => {
  assert.equal(run('x := net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")'), true);
  assert.equal(run('x := net.cidr_contains("10.0.0.0/8", "10.1.2.3")'), true);
  assert.equal(run('x := net.cidr_contains("10.0.0.0/8", "192.168.1.1")'), false);
  assert.equal(run('x := net.cidr_contains("::/80", "::/80")'), true);
  assert.equal(run('x := net.cidr_contains("::/0", "1.2.3.4")'), false);
  assert.equal(run('x := net.cidr_contains("10.0.0.0/8", "::ffff:10.1.2.3")'), true);
  assert.equal(run('x := net.cidr_contains("::/0", "::ffff:10.0.0.0/120")'), false);
});

test('net.cidr_intersects masks host bits before comparing', () => {
  assert.equal(run('x := net.cidr_intersects("192.168.1.77/25", "192.168.1.1/25")'), true);
  assert.equal(run('x := net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), false);
  assert.equal(run('x := net.cidr_intersects("0.0.0.0/0", "::/0")'), false);
});

test('errors are in OPA words, with the operand position OPA reports', () => {
  assert.throws(
    () => run('x := net.cidr_contains("10.1.2.3", "10.1.2.3")'),
    /net\.cidr_contains: invalid CIDR address: 10\.1\.2\.3/,
  );
  assert.throws(
    () => run('x := net.cidr_contains("10.0.0.0/8", "bogus")'),
    /not a valid textual representation of an IP address or CIDR: bogus/,
  );
  assert.throws(
    () => run('x := net.cidr_intersects("10.0.0.0/8", "bogus")'),
    /net\.cidr_intersects: invalid CIDR address: bogus/,
  );
  assert.throws(
    () => run('x := net.cidr_contains("10.0.0.0/8", input)', 5),
    /net\.cidr_contains: operand 1 must be string but got number/,
  );
});

test('the exports keep the textual family and mask the network address', () => {
  assert.deepEqual(parseIP('10.1.2.3'), { bytes: [10, 1, 2, 3] });
  assert.equal(parseIP('::ffff:10.1.2.3').bytes.length, 16);
  assert.equal(parseIP('bogus'), null);
  assert.deepEqual(parseCIDR('10.1.2.3/8'), { ip: [10, 0, 0, 0], bits: 8 });
  assert.equal(parseCIDR('10.1.2.3'), null);
});
