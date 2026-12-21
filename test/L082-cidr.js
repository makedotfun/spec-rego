// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects.
// Expectations cross-checked against OPA v1.23.0 (opa eval --strict-builtin-errors).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';
import { rego } from '../src/index.js';

const value = (query, opts = {}) => JSON.parse(rego({ modules: [], query, strict: true, ...opts }))[0].expressions[0].value;

function expectErr(query, code, message, opts = {}) {
  assert.throws(
    () => rego({ modules: [], query, strict: true, ...opts }),
    (err) => {
      assert.equal(err.name, 'RegoError');
      assert.equal(err.code, code);
      assert.equal(err.message, message);
      return true;
    },
  );
}

test('cidr_is_valid follows Go ParseCIDR, non-strings are false', () => {
  assert.equal(value('net.cidr_is_valid("10.0.0.0/8")'), true);
  assert.equal(value('net.cidr_is_valid("10.0.0.0/08")'), true);
  assert.equal(value('net.cidr_is_valid("::ffff:10.0.0.0/120")'), true);
  assert.equal(value('net.cidr_is_valid("010.0.0.0/8")'), false);
  assert.equal(value('net.cidr_is_valid("10.0.0.0/33")'), false);
  assert.equal(value('net.cidr_is_valid("fe80::1%eth0/64")'), false);
  assert.equal(value('net.cidr_is_valid("1::2::3/64")'), false);
  assert.equal(value('net.cidr_is_valid(input.x)', { input: '{"x": 42}' }), false);
  assert.equal(value('net.cidr_is_valid(input.x)', { input: '{"x": null}' }), false);
});

test('cidr_contains over networks, bare addresses and mapped forms', () => {
  assert.equal(value('net.cidr_contains("10.0.0.0/8", "10.1.2.0/24")'), true);
  assert.equal(value('net.cidr_contains("10.0.0.0/8", "::ffff:10.1.2.3")'), true);
  assert.equal(value('net.cidr_contains("::ffff:10.0.0.0/104", "10.1.2.3")'), true);
  assert.equal(value('net.cidr_contains("::/0", "::ffff:10.0.0.1")'), false);
  assert.equal(value('net.cidr_contains("::/80", "::/80")'), true);
  assert.equal(value('net.cidr_contains("2001:db8::/32", "2001:db9::/48")'), false);
  assert.equal(value('net.cidr_contains("0.0.0.0/0", "::/0")'), false);
});

test('cidr_intersects, host bits masked away', () => {
  assert.equal(value('net.cidr_intersects("192.168.1.77/25", "192.168.1.1/25")'), true);
  assert.equal(value('net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), false);
  assert.equal(value('net.cidr_intersects("10.1.2.3/8", "::/0")'), false);
});

test('errors keep OPA wording and operand positions', () => {
  expectErr(
    'net.cidr_contains("10.1.2.3", "10.1.2.3")',
    'eval_builtin_error',
    'net.cidr_contains: invalid CIDR address: 10.1.2.3',
  );
  expectErr(
    'net.cidr_contains("10.0.0.0/8", "nope")',
    'eval_builtin_error',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: nope',
  );
  expectErr(
    'net.cidr_contains("10.0.0.0/8", input.x)',
    'eval_type_error',
    'net.cidr_contains: operand 1 must be string but got number',
    { input: '{"x": 2}' },
  );
  expectErr(
    'net.cidr_intersects("10.0.0.0/8", input.x)',
    'eval_type_error',
    'net.cidr_intersects: operand 1 must be string but got null',
    { input: '{"x": null}' },
  );
});

test('parseCIDR and parseIP exports', () => {
  const net = parseCIDR('10.1.2.3/24');
  assert.deepEqual([...net.ip], [10, 1, 2, 0]);
  assert.equal(net.bits, 24);
  assert.equal(parseCIDR('10.0.0.0/33'), null);
  assert.deepEqual([...parseIP('10.1.2.3').bytes], [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 255, 255, 10, 1, 2, 3]);
  assert.equal(parseIP('fe80::1%eth0'), null);
});
