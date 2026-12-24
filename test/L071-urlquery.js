import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

function check(name, term) {
  const result = JSON.parse(rego({ query: `x := urlquery.${name}(${term})`, strict: true }));
  return result[0].bindings.x;
}

test('encodes UTF-8 bytes and distinguishes plus from space', () => {
  assert.equal(check('encode', '"a b+é~!*\'()"'), 'a+b%2B%C3%A9~%21%2A%27%28%29');
  assert.equal(check('decode', '"%e2%82%Ac+%2b%00"'), '€ +\0');
  assert.equal(check('decode', '"%E2%82%FF"'), '\ufffd\ufffd\ufffd');
});

test('sorts object keys and preserves order inside repeated parameters', () => {
  assert.equal(check('encode_object', '{"z": ["second", "first"], "é": "✓", "a": {"b", "a"}, "omit": []}'),
    'a=a&a=b&z=second&z=first&%C3%A9=%E2%9C%93');
  assert.deepEqual(check('decode_object', '"b&%61=x&a=y&=blank&&c=x%3By=z"'),
    { '': ['blank'], a: ['x', 'y'], b: [''], c: ['x;y=z'] });
});

test('strict errors preserve the malformed escape and semicolon precedence', () => {
  assert.throws(() => check('decode', '"%x😀"'), {
    code: 'eval_builtin_error',
    message: 'urlquery.decode: invalid URL escape "%x\\xf0"',
  });
  assert.throws(() => check('decode_object', '"x=%XX&y;z"'), {
    code: 'eval_builtin_error',
    message: 'urlquery.decode_object: invalid semicolon separator in query',
  });
  assert.deepEqual(JSON.parse(rego({ query: 'urlquery.decode("%")' })), []);
});

test('encodes composite object keys as compact JSON', () => {
  assert.equal(check('encode_object', '{[1, 2]: "x"}'), '%5B1%2C2%5D=x');
  assert.equal(check('encode_object', '{{1, 2}: "x"}'), '%5B1%2C2%5D=x');
  assert.equal(check('encode_object', '{{"a": 1}: "x"}'), '%7B%22a%22%3A1%7D=x');
  assert.equal(check('encode_object', '{["<"]: "x"}'), '%5B%22%5Cu003c%22%5D=x');
});
