// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';

const valueOf = (expr, input) => {
  const out = rego({ query: `x := ${expr}`, input });
  const m = /^\[\{"bindings":\{"x":(.*)\},"expressions":/.exec(out);
  return m === null ? undefined : m[1];
};
const is = (expr, expected, input) => assert.equal(valueOf(expr, input), expected, expr);
const fails = (expr, code, message, input) => {
  assert.throws(() => rego({ query: `x := ${expr}`, input, strict: true }), (err) => {
    assert.equal(err.code, code, expr);
    assert.equal(err.message, message, expr);
    return true;
  });
};

test('cidr_is_valid', () => {
  is('net.cidr_is_valid("192.168.1.0/24")', 'true');
  is('net.cidr_is_valid("0.0.0.0/0")', 'true');
  is('net.cidr_is_valid("::/0")', 'true');
  is('net.cidr_is_valid("2001:db8::1/128")', 'true');
  is('net.cidr_is_valid("192.168.1.2")', 'false');
  is('net.cidr_is_valid("")', 'false');
  is('net.cidr_is_valid("10.0.0.0/33")', 'false');
  is('net.cidr_is_valid("::/129")', 'false');
  is('net.cidr_is_valid("010.0.0.0/8")', 'false');
  is('net.cidr_is_valid("10.0.0.256/8")', 'false');
  is('net.cidr_is_valid("fe80::1%eth0/64")', 'false');
  is('net.cidr_is_valid("1:2:3:4:5:6:7:8:9/64")', 'false');
  is('net.cidr_is_valid("1::2::3/64")', 'false');
  is('net.cidr_is_valid("10.0.0.0/024")', 'true');
  is('net.cidr_is_valid("10.0.0.0/00")', 'true');
  is('net.cidr_is_valid("::ffff:10.0.0.0/120")', 'true');
  is('net.cidr_is_valid("::ffff:10.0.0.0/129")', 'false');
  is('net.cidr_is_valid(input.x)', 'false', JSON.stringify({ x: 3 }));
  is('net.cidr_is_valid(input.x)', 'false', JSON.stringify({ x: true }));
  is('net.cidr_is_valid(input.x)', 'false', JSON.stringify({ x: null }));
  is('net.cidr_is_valid(input.x)', 'false', JSON.stringify({ x: ['10.0.0.0/8'] }));
  is('net.cidr_is_valid(input.x)', 'false', JSON.stringify({ x: { a: 1 } }));
});

test('cidr_contains', () => {
  is('net.cidr_contains("10.0.0.0/8", "10.1.2.3")', 'true');
  is('net.cidr_contains("10.0.0.0/8", "192.168.1.1")', 'false');
  is('net.cidr_contains("10.0.0.0/8", "10.1.0.0/24")', 'true');
  is('net.cidr_contains("172.17.0.0/24", "172.17.0.0/16")', 'false');
  is('net.cidr_contains("::/0", "1.2.3.4")', 'false');
  is('net.cidr_contains("0.0.0.0/0", "::1")', 'false');
  is('net.cidr_contains("2001:db8::/32", "2001:db8:1::/48")', 'true');
  is('net.cidr_contains("10.1.2.3/24", "10.1.2.200")', 'true');
  is('net.cidr_contains("10.0.0.0/8", "::ffff:10.1.2.3")', 'true');
  is('net.cidr_contains("::ffff:10.0.0.0/104", "10.1.2.3")', 'true');
  is('net.cidr_contains("::ffff:10.0.0.0/104", "::ffff:10.1.0.0/112")', 'true');
  is('net.cidr_contains("10.0.0.0/8", "::ffff:10.1.0.0/112")', 'true');
  is('net.cidr_contains("::ffff:10.0.0.0/96", "192.168.1.1")', 'true');
  is('net.cidr_contains("::/96", "::ffff:10.0.0.0/120")', 'false');
  is('net.cidr_contains("::/0", "::ffff:10.1.2.3")', 'false');
  is('net.cidr_contains("::ffff:10.0.0.0/24", "2001:db8::1")', 'false');
  is('net.cidr_contains("::ffff:10.0.0.0/24", "::1")', 'true');
  is('net.cidr_contains("10.0.0.0/08", "10.1.2.3")', 'true');
});

test('cidr_intersects', () => {
  is('net.cidr_intersects("192.168.1.0/25", "192.168.1.64/25")', 'true');
  is('net.cidr_intersects("192.168.1.0/24", "192.168.2.0/24")', 'false');
  is('net.cidr_intersects("10.1.2.3/24", "10.1.0.0/16")', 'true');
  is('net.cidr_intersects("::/0", "10.0.0.0/8")', 'false');
  is('net.cidr_intersects("10.0.0.0/8", "::ffff:10.1.0.0/112")', 'true');
  is('net.cidr_intersects("::/96", "::ffff:10.0.0.0/120")', 'false');
  is('net.cidr_intersects("::ffff:10.0.0.0/96", "192.168.0.0/16")', 'true');
  is('net.cidr_intersects("::ffff:10.0.0.0/24", "::/8")', 'true');
});

test('errors', () => {
  fails('net.cidr_contains("10.1.2.3", "10.1.2.3")', 'eval_builtin_error',
    'net.cidr_contains: invalid CIDR address: 10.1.2.3');
  fails('net.cidr_intersects("10.1.2.0/24", "::1")', 'eval_builtin_error',
    'net.cidr_intersects: invalid CIDR address: ::1');
  fails('net.cidr_contains("10.0.0.0/8", "not-an-ip")', 'eval_builtin_error',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: not-an-ip');
  fails('net.cidr_contains("10.0.0.0/8", "10.0.0.0/33")', 'eval_builtin_error',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: 10.0.0.0/33');
  is('net.cidr_contains("10.0.0.0/8", input.x)', undefined, JSON.stringify({ x: 'nope' }));
  fails('net.cidr_contains("10.0.0.0/8", input.x)', 'eval_type_error',
    'net.cidr_contains: operand 1 must be string but got number', JSON.stringify({ x: 3 }));
  fails('net.cidr_intersects("10.0.0.0/8", input.x)', 'eval_type_error',
    'net.cidr_intersects: operand 1 must be string but got number', JSON.stringify({ x: 3 }));
});

test('shared exports', () => {
  assert.deepEqual(parseIP('192.0.2.1'), { bytes: [192, 0, 2, 1] });
  assert.deepEqual(parseIP('::ffff:192.0.2.1').bytes.slice(10), [255, 255, 192, 0, 2, 1]);
  assert.equal(parseIP('010.0.0.1'), null);
  assert.deepEqual(parseCIDR('10.1.2.3/24'), { ip: [10, 1, 2, 3], bits: 24 });
  assert.equal(parseCIDR('10.1.2.3'), null);
  assert.deepEqual(parseCIDR('10.1.2.3/024'), { ip: [10, 1, 2, 3], bits: 24 });
});
