// L082-cidr: net.cidr_is_valid, net.cidr_contains, net.cidr_intersects. Expected outcomes are OPA
// v1.23.0's: Go's net.ParseCIDR/ParseIP grammar (leading-zero octets and zones refused, a prefix length
// with leading zeros taken), families that never mix except through the IPv4-mapped form, host bits
// masked, and OPA's own error words, including operand 1 named for a non-string second operand.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { parseCIDR, parseIP } from '../src/builtins/cidr.js';
import { rego } from '../src/index.js';

const value = (query, extra = {}) =>
  JSON.parse(rego({ query: `x := ${query}`, ...extra })).map((row) => row.bindings.x);
const fails = (query, code, message, extra = {}) => {
  assert.deepEqual(JSON.parse(rego({ query: `x := ${query}`, ...extra })), [], `${query} loose`);
  assert.throws(
    () => rego({ query: `x := ${query}`, strict: true, ...extra }),
    (err) => {
      assert.deepEqual([err.name, err.code, err.message], ['RegoError', code, message]);
      return true;
    },
    query,
  );
};
const builtinFails = (query, message, extra) =>
  fails(query, 'eval_builtin_error', message, extra);

test('net.cidr_is_valid over Go ParseCIDR grammar', () => {
  for (const text of ['192.168.1.0/24', '0.0.0.0/0', '255.255.255.255/32', '::/0', '::1/128',
    '2001:db8::/32', '1:2:3:4:5:6:7::/64', '1:2:3:4:5:6:1.2.3.4/64', '::ffff:1.2.3.0/120',
    '::ffff:1.2.3.4/8', '10.0.0.0/08', '10.0.0.0/0008', '::/0128', 'ABCD::ef01/64']) {
    assert.deepEqual(value(`net.cidr_is_valid("${text}")`), [true], text);
  }
  for (const text of ['', '192.168.1.2', '::1', '010.1.2.0/24', '1.2.3.256/24', '1.2.3/24',
    '1.2.3.4.5/24', 'fe80::1%eth0/64', 'fe80::%/64', '1::2::3/64', '12345::/64', '1:2:3:4:5:6:7:8::/64',
    '::ffff:010.1.2.3/120', '1.2.3.4/33', '::1/129', '10.0.0.0/+8', '10.0.0.0/-1', '10.0.0.0/ 8',
    '10.0.0.0/8 ', '10.0.0.0/', '/24', '10.0.0.0/24/1', '[::1]/128', ' 10.0.0.0/8']) {
    assert.deepEqual(value(`net.cidr_is_valid("${text}")`), [false], text);
  }
  // A non-string operand is false, never an error.
  assert.deepEqual(value('net.cidr_is_valid(input)', { input: '1' }), [false]);
  assert.deepEqual(value('net.cidr_is_valid(input)', { input: 'null' }), [false]);
});

test('net.cidr_contains: CIDR against IP and CIDR, host bits masked', () => {
  assert.deepEqual(value('net.cidr_contains("10.0.0.0/8", "10.1.2.3")'), [true]);
  assert.deepEqual(value('net.cidr_contains("10.1.2.3/24", "10.1.2.3")'), [true]);
  assert.deepEqual(value('net.cidr_contains("10.1.2.0/25", "10.1.2.128/25")'), [false]);
  assert.deepEqual(value('net.cidr_contains("10.1.2.0/25", "10.1.2.127")'), [true]);
  assert.deepEqual(value('net.cidr_contains("::/80", "::/80")'), [true]);
  assert.deepEqual(value('net.cidr_contains("::/0", "2001:db8::1")'), [true]);
  assert.deepEqual(value('net.cidr_contains("0.0.0.0/0", "255.255.255.255")'), [true]);
  assert.deepEqual(value('net.cidr_contains("2001:db8::1/128", "2001:db8::1")'), [true]);
  assert.deepEqual(value('net.cidr_contains("2001:db8::1/128", "2001:db8::2")'), [false]);
});

test('families never mix, except through the IPv4-mapped form', () => {
  assert.deepEqual(value('net.cidr_contains("::/0", "1.2.3.4")'), [false]);
  assert.deepEqual(value('net.cidr_contains("::/0", "1.2.3.0/24")'), [false]);
  assert.deepEqual(value('net.cidr_contains("0.0.0.0/0", "::1")'), [false]);
  assert.deepEqual(value('net.cidr_contains("::ffff:1.2.3.0/120", "1.2.3.4")'), [true]);
  assert.deepEqual(value('net.cidr_contains("1.2.3.0/24", "::ffff:1.2.3.4")'), [true]);
  assert.deepEqual(value('net.cidr_contains("1.2.3.0/24", "::ffff:1.2.3.0/120")'), [true]);
  assert.deepEqual(value('net.cidr_contains("::ffff:1.2.3.0/120", "1.2.3.0/24")'), [true]);
  assert.deepEqual(value('net.cidr_contains("::ffff:0.0.0.0/96", "1.2.3.4")'), [true]);
  assert.deepEqual(value('net.cidr_contains("::ffff:0.0.0.0/96", "::1")'), [false]);
  assert.deepEqual(value('net.cidr_contains("::/0", "::ffff:1.2.3.4")'), [false]);
  assert.deepEqual(value('net.cidr_contains("::ffff:1.2.3.0/95", "::ffff:1.2.3.4")'), [false]);
  assert.deepEqual(value('net.cidr_contains("::ffff:1.2.3.0/80", "::1")'), [true]);
  assert.deepEqual(value('net.cidr_intersects("::ffff:10.0.0.0/104", "10.0.0.0/8")'), [true]);
  assert.deepEqual(value('net.cidr_intersects("::/0", "::ffff:10.0.0.0/104")'), [false]);
  assert.deepEqual(value('net.cidr_intersects("0.0.0.0/0", "::/0")'), [false]);
});

test('net.cidr_intersects masks host bits before the overlap test', () => {
  assert.deepEqual(value('net.cidr_intersects("192.168.1.77/25", "192.168.1.1/25")'), [true]);
  assert.deepEqual(value('net.cidr_intersects("192.168.1.77/25", "192.168.1.200/25")'), [false]);
  assert.deepEqual(value('net.cidr_intersects("10.1.2.0/25", "10.1.2.128/25")'), [false]);
  assert.deepEqual(value('net.cidr_intersects("::/1", "8000::/1")'), [false]);
  assert.deepEqual(value('net.cidr_intersects("::/1", "7fff::/16")'), [true]);
});

test('errors: invalid CIDR, an unparseable second operand, non-strings', () => {
  builtinFails('net.cidr_contains("10.1.2.3", "10.1.2.3")',
    'net.cidr_contains: invalid CIDR address: 10.1.2.3');
  builtinFails('net.cidr_contains("not-a-cidr", "10.1.2.3")',
    'net.cidr_contains: invalid CIDR address: not-a-cidr');
  builtinFails('net.cidr_contains("10.0.0.0/8", "not-a-cidr")',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: not-a-cidr');
  builtinFails('net.cidr_contains("10.0.0.0/8", "10.0.0.0/33")',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: 10.0.0.0/33');
  builtinFails('net.cidr_contains("10.0.0.0/8", "fe80::1%eth0")',
    'net.cidr_contains: not a valid textual representation of an IP address or CIDR: fe80::1%eth0');
  builtinFails('net.cidr_intersects("10.1.2.0/24", "10.1.2.3")',
    'net.cidr_intersects: invalid CIDR address: 10.1.2.3');
  builtinFails('net.cidr_intersects("bad", "also-bad")',
    'net.cidr_intersects: invalid CIDR address: bad');
  // OPA names operand 1 for a non-string on either side.
  fails('net.cidr_contains("10.0.0.0/8", input)', 'eval_type_error',
    'net.cidr_contains: operand 1 must be string but got number', { input: '1' });
  fails('net.cidr_contains(input, "10.1.2.3")', 'eval_type_error',
    'net.cidr_contains: operand 1 must be string but got array', { input: '[1]' });
  fails('net.cidr_intersects("10.0.0.0/8", input)', 'eval_type_error',
    'net.cidr_intersects: operand 1 must be string but got boolean', { input: 'true' });
  // The first operand is parsed whole before the second is looked at.
  builtinFails('net.cidr_intersects("bad", input)',
    'net.cidr_intersects: invalid CIDR address: bad', { input: '1' });
});

test('the parseCIDR and parseIP exports for the leaves below', () => {
  assert.deepEqual(parseCIDR('10.1.2.3/8'), { ip: [10, 0, 0, 0], bits: 8 });
  assert.deepEqual(parseCIDR('::ffff:10.1.2.3/104'), { ip: [10, 0, 0, 0], bits: 8 });
  assert.equal(parseCIDR('::ffff:1.2.3.0/95').ip.length, 16);
  assert.equal(parseCIDR('::ffff:1.2.3.0/95').bits, 95);
  assert.deepEqual(parseCIDR('2001:db8::1/32').ip.slice(0, 4), [0x20, 0x01, 0x0d, 0xb8]);
  assert.equal(parseCIDR('10.1.2.3'), null);
  assert.equal(parseCIDR(42), null);
  assert.deepEqual(parseIP('1.2.3.4'), { bytes: [1, 2, 3, 4] });
  assert.deepEqual(parseIP('::ffff:1.2.3.4'), { bytes: [1, 2, 3, 4] });
  assert.equal(parseIP('::1').bytes.length, 16);
  assert.equal(parseIP('fe80::1%eth0'), null);
  assert.equal(parseIP('010.1.2.3'), null);
});
