// L084-cidr-expand: net.cidr_expand. Expected outcomes are OPA v1.23.0's: the set of every address
// string in the prefix, network and broadcast included, host bits masked off. A set serialises in
// string order, so e.g. a /29 ending .15 lists .10 before .8.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const value = (expr, opts) => rows(`x := ${expr}`, opts)[0]?.bindings?.x;
const expand = (cidr) => value(`net.cidr_expand(${JSON.stringify(cidr)})`);
const viaInput = (x, strict = true) => rego({
  query: 'x := net.cidr_expand(input.x)',
  input: JSON.stringify({ x }),
  strict,
});

test('IPv4 prefixes expand network through broadcast, host bits masked', () => {
  assert.deepEqual(expand('192.168.1.1/30'),
    ['192.168.1.0', '192.168.1.1', '192.168.1.2', '192.168.1.3']);
  assert.deepEqual(expand('172.16.100.255/30'),
    ['172.16.100.252', '172.16.100.253', '172.16.100.254', '172.16.100.255']);
  assert.deepEqual(expand('192.168.1.1/32'), ['192.168.1.1']);
  assert.deepEqual(expand('10.0.0.1/31'), ['10.0.0.0', '10.0.0.1']);
  assert.deepEqual(expand('0.0.0.0/32'), ['0.0.0.0']);
  assert.deepEqual(expand('255.255.255.255/32'), ['255.255.255.255']);
  // Set order is string order, not address order.
  assert.deepEqual(expand('192.168.1.9/29'), [
    '192.168.1.10', '192.168.1.11', '192.168.1.12', '192.168.1.13',
    '192.168.1.14', '192.168.1.15', '192.168.1.8', '192.168.1.9',
  ]);
  assert.equal(value('count(net.cidr_expand("10.0.0.0/24"))'), 256);
  assert.equal(value('count(net.cidr_expand("10.0.0.0/22"))'), 1024);
  assert.equal(value('"10.0.0.255" in net.cidr_expand("10.0.0.0/24")'), true);
  // A mask with leading zeros is Go's decimal mask parse.
  assert.deepEqual(expand('192.168.1.1/030'), expand('192.168.1.1/30'));
  assert.deepEqual(expand('192.168.1.1/00032'), ['192.168.1.1']);
});

test('the answer is a set of strings, in both call shapes', () => {
  assert.equal(
    value('net.cidr_expand("10.0.0.0/31") == {"10.0.0.0", "10.0.0.1"}'),
    true,
  );
  assert.deepEqual(rows('net.cidr_expand("10.0.0.0/31", x)')[0].bindings,
    { x: ['10.0.0.0', '10.0.0.1'] });
});

test('IPv6 prefixes expand with Go IP.String() formatting', () => {
  assert.deepEqual(expand('2001:db8::1/126'),
    ['2001:db8::', '2001:db8::1', '2001:db8::2', '2001:db8::3']);
  assert.deepEqual(expand('2001:db8::3/127'), ['2001:db8::2', '2001:db8::3']);
  assert.deepEqual(expand('::1/128'), ['::1']);
  assert.deepEqual(expand('::/128'), ['::']);
  assert.deepEqual(expand('fe80::1/128'), ['fe80::1']);
  assert.deepEqual(expand('2001:DB8:0:0:0:0:0:1/128'), ['2001:db8::1']);
  assert.deepEqual(expand('2001:db8:1:2:3:4:5:6/128'), ['2001:db8:1:2:3:4:5:6']);
  // Longest zero run of at least two groups compresses; a lone zero group does not.
  assert.deepEqual(expand('2001:0:0:1:0:0:0:1/128'), ['2001:0:0:1::1']);
  assert.deepEqual(expand('2001:db8:0:1:1:1:1:1/128'), ['2001:db8:0:1:1:1:1:1']);
  // On a tie the first run compresses.
  assert.deepEqual(expand('2001:0:0:1:1:0:0:1/128'), ['2001::1:1:0:0:1']);
  assert.deepEqual(expand('0:0:0:0:0:0:0:0/127'), ['::', '::1']);
  assert.equal(value('count(net.cidr_expand("2001:db8::/120"))'), 256);
});

test('IPv4-mapped IPv6 with a 96-128 mask expands as IPv4; a dotted tail alone does not', () => {
  assert.deepEqual(expand('::ffff:192.168.1.1/126'),
    ['192.168.1.0', '192.168.1.1', '192.168.1.2', '192.168.1.3']);
  assert.deepEqual(expand('::ffff:192.168.1.1/128'), ['192.168.1.1']);
  assert.deepEqual(expand('::ffff:c0a8:101/126'),
    ['192.168.1.0', '192.168.1.1', '192.168.1.2', '192.168.1.3']);
  assert.deepEqual(expand('0:0:0:0:0:ffff:10.0.0.1/127'), ['10.0.0.0', '10.0.0.1']);
  // Not mapped (no ffff group): the tail prints in hex, as Go prints it.
  assert.deepEqual(expand('::192.168.1.0/126'),
    ['::c0a8:100', '::c0a8:101', '::c0a8:102', '::c0a8:103']);
});

test('a malformed CIDR is the invalid-CIDR builtin error, undefined when not strict', () => {
  for (const cidr of [
    '', '192.168.1.1', '::1', '192.168.1.1/33', '::1/129', '::ffff:10.0.0.0/129',
    '10.0.0.0/+30', '10.0.0.0/-1', '10.0.0.0/ 30', '10.0.0.0/30 ', '10.0.0.0/',
    '10.0.0.0/255.255.255.0', '10.0.0.0/24/1', '/24', '010.0.0.0/24', '256.0.0.0/24',
    '10.0.0/24', '10.0.0.0.0/24', 'fe80::1%eth0/128', '1::2::3/64', '12345::/64',
    '2001:db8:::1/128', '2001:db8::g/128', ' 10.0.0.0/24', '10.0.0.0 /24', 'bad',
    '10.0.0.0/999999999999999999999',
  ]) {
    const expr = `net.cidr_expand(${JSON.stringify(cidr)})`;
    assert.throws(
      () => rego({ query: `x := ${expr}`, strict: true }),
      (err) => err.code === 'eval_builtin_error'
        && err.message === `net.cidr_expand: invalid CIDR address: ${cidr}`,
      cidr,
    );
    assert.equal(rego({ query: `x := ${expr}` }), '[]', cidr);
  }
});

test('a non-string operand is the operand type error; a static one is a compile error', () => {
  for (const [x, type] of [[42, 'number'], [null, 'null'], [[], 'array'], [{}, 'object'], [true, 'boolean']]) {
    assert.throws(
      () => viaInput(x),
      (err) => err.code === 'eval_type_error'
        && err.message === `net.cidr_expand: operand 1 must be string but got ${type}`,
    );
    assert.equal(viaInput(x, false), '[]');
  }
  for (const query of [
    'x := net.cidr_expand(42)',
    'x := net.cidr_expand()',
    'x := net.cidr_expand("10.0.0.0/30", "extra", 3)',
  ]) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
