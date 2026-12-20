import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { builtinOf } from '../src/core/registry.js';
import { parseIP, parseCIDR } from '../src/builtins/cidr.js';

const call = (name, ...args) => builtinOf('net.cidr_' + name).fn(args);

test('strict address syntax, including a dotted IPv6 tail', () => {
  assert.deepEqual(parseIP('::FFFF:192.0.2.1'), { bytes: [192, 0, 2, 1] });
  assert.deepEqual(parseIP('2001:db8::192.0.2.1').bytes.slice(-4), [192, 0, 2, 1]);
  for (const s of ['1.2.03.4', '255.1.0.256', '1:2:3:4:5:6:7:8::', '::0::', '1.2.3.4::', '::00000', '::1%lo']) {
    assert.equal(parseIP(s), null, s);
  }
});

test('a prefix is masked before detecting an IPv4 mapping', () => {
  assert.deepEqual(parseCIDR('::FFFF:c000:2ef/120'), parseCIDR('192.0.2.0/24'));
  assert.deepEqual(parseCIDR('::ffff:192.0.2.8/95'), parseCIDR('::fffe:0:0/95'));
  assert.equal(parseCIDR('192.0.2.63/027').ip.bytes[3], 32);
  for (const s of ['0.0.0.0/33', '::/129', '::/1/2', '::1/', '::/ 1', '::/+1', '::/1\n', null, []]) {
    assert.equal(call('is_valid', s), false);
  }
});

test('containment checks the whole subnet, overlap works in either direction', () => {
  const wide = '192.0.2.126/25';
  const narrow = '192.0.2.0/26';
  assert.equal(call('contains', narrow, wide), false);
  assert.equal(call('intersects', narrow, wide), true);
  assert.equal(call('contains', wide, narrow), true);
  assert.equal(call('contains', wide, '::ffff:192.0.2.127'), true);
  assert.equal(call('intersects', wide, '192.0.2.128/25'), false);
  assert.equal(call('contains', '::/0', '192.0.2.0'), false);
});

test('every bit matters at the single-address boundary', () => {
  const leaf = '2001:db8:bad::a4/127';
  for (const [last, expected] of [['a3', false], ['a4', true], ['a5', true], ['a6', false]]) {
    assert.equal(call('contains', leaf, '2001:0DB8:bad::' + last), expected);
  }
  assert.equal(call('intersects', leaf, '2001:db8:bad::a5/128'), true);
});

test('invalid operand handling belongs to the evaluator', () => {
  const query = 'v = net.cidr_contains("::/32", input)';
  assert.equal(rego({ query, input: 'false' }), '[]');
  assert.throws(() => rego({ query, input: 'false', strict: true }), {
    code: 'eval_type_error', message: 'net.cidr_contains: operand 1 must be string but got boolean',
  });
  assert.throws(() => call('intersects', 'bad', null), {
    code: 'eval_builtin_error', message: 'net.cidr_intersects: invalid CIDR address: bad',
  });
});
