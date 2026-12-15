// L088-jwt-decode: io.jwt.decode. Expected outcomes are OPA v1.23.0's: [header, payload,
// signature-hex], nested cty=JWT unwrapped to the innermost token, JWE refused, and every
// failure the eval_builtin_error in OPA's words (undefined when not strict).

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const rows = (query, opts = {}) => JSON.parse(rego({ query, ...opts }));
const raw = (token, strict = false) => rego({
  query: 'x := io.jwt.decode(input.t)', input: JSON.stringify({ t: token }), strict,
});
const value = (token) => JSON.parse(raw(token))[0]?.bindings?.x;
const b64 = (s) => Buffer.from(s, 'utf8').toString('base64url');
const token = (header, payload, sig = '') => `${b64(header)}.${b64(payload)}.${sig}`;
const SIMPLE = 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9'
  + '.eyJzdWIiOiIwIiwiaXNzIjoib3BhIn0.XmVoLoHI3pxMtMO_WRONMSJzGUDP9pDjy8Jp0_tdRXY';
const SIG = '5e65682e81c8de9c4cb4c3bf59138d3122731940cff690e3cbc269d3fb5d4576';

function fails(tok, message) {
  assert.throws(() => raw(tok, true),
    (err) => err.code === 'eval_builtin_error' && err.message === `io.jwt.decode: ${message}`, tok);
  assert.equal(raw(tok), '[]', tok);
}

test('decodes header, payload and the signature as hex', () => {
  assert.deepEqual(value(SIMPLE), [{ alg: 'HS256', typ: 'JWT' }, { iss: 'opa', sub: '0' }, SIG]);
  assert.deepEqual(rows(`io.jwt.decode("${SIMPLE}", [x, y, z])`)[0].bindings,
    { x: { alg: 'HS256', typ: 'JWT' }, y: { iss: 'opa', sub: '0' }, z: SIG });
  assert.deepEqual(value(token('{"alg":"none"}', '{"a":[1,"10",{"b":null}],"c":true}')),
    [{ alg: 'none' }, { a: [1, '10', { b: null }], c: true }, '']);
  // Signature bytes are hexed as bytes, even when they are not valid UTF-8.
  const sig = Buffer.from([0xff, 0x00, 0xab, 0x10]).toString('base64url');
  assert.equal(value(token('{}', '{}', sig))[2], 'ff00ab10');
  // Padded sections decode too, and CR/LF inside a section are ignored.
  assert.deepEqual(value(`${b64('{"a":1}')}==.${b64('{}')}=.`), [{ a: 1 }, {}, '']);
  assert.deepEqual(value(token('{}', '{}').replace('e30', 'e\n30')), [{}, {}, '']);
});

test('numbers keep their text and a repeated key keeps its last value', () => {
  const tok = token('{"n":1.0}', '{"a":1e3,"a":2,"big":123456789012345678901234567890,"f":-0.50}');
  const out = raw(tok);
  assert.ok(out.includes('"n":1.0'), out);
  assert.ok(out.includes('"a":2'), out);
  assert.ok(out.includes('"big":123456789012345678901234567890'), out);
  assert.ok(out.includes('"f":-0.50'), out);
  const dup = token('{}', '{"iss": "not opa", "iss": "opa"}');
  assert.deepEqual(value(dup)[1], { iss: 'opa' });
});

test('a nested token answers the innermost triple, outer signature unread', () => {
  const inner = token('{"alg":"HS256","typ":"JWT"}', '{"iss":"opa","sub":"0"}',
    'XmVoLoHI3pxMtMO_WRONMSJzGUDP9pDjy8Jp0_tdRXY');
  const outer = token('{"alg":"HS256","typ":"JWT","cty":"JWT"}', `"${inner}"`, '!!!');
  assert.deepEqual(value(outer), [{ alg: 'HS256', typ: 'JWT' }, { iss: 'opa', sub: '0' }, SIG]);
  const unquoted = token('{"cty":"JWT"}', inner);
  assert.deepEqual(value(unquoted), value(inner));
  const double = token('{"cty":"JWT"}', `"${outer.replace('.!!!', '.AA')}"`);
  assert.deepEqual(value(double), value(inner));
  // cty is case-sensitive here: "jwt" is no nesting, so the quoted payload is no object.
  fails(token('{"cty":"jwt"}', `"${inner}"`), 'decoded JSON type was not an Object');
  // A non-string cty is not "JWT" either; the payload stands as it is.
  assert.deepEqual(value(token('{"cty":1}', '{"a":1}')), [{ cty: 1 }, { a: 1 }, '']);
});

test('period count, JWE and section encoding errors, in OPA\u2019s words and order', () => {
  fails('', 'encoded JWT had no period separators');
  fails('abc', 'encoded JWT had no period separators');
  fails('a.b', 'encoded JWT must have 3 sections, found 2');
  fails('a.b.c.d', 'encoded JWT must have 3 sections, found 4');
  fails(token('{"alg":"HS256","enc":"blah"}', '{}'),
    'JWT is a JWE object, which is not supported');
  fails(token('{"enc":null}', '{}'), 'JWT is a JWE object, which is not supported');
  // JWE is decided before the payload section is even decoded.
  fails(`${b64('{"enc":"x"}')}.!!!.`, 'JWT is a JWE object, which is not supported');
  fails(`eyJhbGciOiJIU^%zI1NiI+sInR5cCI6IkpXVCJ9.${b64('{}')}.`,
    'JWT header had invalid encoding: illegal base64 data at input byte 13');
  fails(`${b64('{}')}.eyJzdWIiOiIwIiwia/XNzIjoib3BhIn0.`,
    'JWT payload had invalid encoding: illegal base64 data at input byte 17');
  fails(`${b64('{}')}.${b64('{}')}.XmVoLoHI3pxMtMO(_WRONMSJzGUDP9pDjy8Jp0_tdRXY`,
    'JWT signature had invalid encoding: illegal base64 data at input byte 15');
  fails(`abcde.${b64('{}')}.`,
    'JWT header had invalid encoding: illegal base64 data at input byte 4');
  fails(`${b64('{}')}.${b64('{}')}.====`,
    'JWT signature had invalid encoding: illegal base64 data at input byte 0');
});

test('header and payload must be JSON objects', () => {
  fails('..', 'bad JWT header: invalid JSON: unexpected end of JSON input');
  fails(token('[1]', '{}'), 'bad JWT header: decoded JSON type was not an Object');
  fails(token('"x"', '{}'), 'bad JWT header: decoded JSON type was not an Object');
  fails(token('{,}', '{}'),
    "bad JWT header: invalid JSON: invalid character ',' "
    + 'looking for beginning of object key string');
  fails(token('{}', ''), 'invalid JSON: unexpected end of JSON input');
  fails(token('{}', '[1]'), 'decoded JSON type was not an Object');
  fails(token('{}', 'null'), 'decoded JSON type was not an Object');
  fails(token('{}', 'x'),
    "invalid JSON: invalid character 'x' looking for beginning of value");
  fails(token('{}', '{"a":}'),
    "invalid JSON: invalid character '}' looking for beginning of value");
  fails(token('{}', '{"a":1} garbage'),
    "invalid JSON: invalid character 'g' after top-level value");
  // The payload JSON is read before the signature section is decoded.
  fails(`${b64('{}')}.${b64('[1]')}.!!!`, 'decoded JSON type was not an Object');
});

test('a non-string operand is the operand type error', () => {
  for (const [x, type] of [[42, 'number'], [null, 'null'], [true, 'boolean'],
    [[], 'array'], [{}, 'object']]) {
    const opts = { input: JSON.stringify({ x }), strict: true };
    assert.throws(() => rego({ query: 'x := io.jwt.decode(input.x)', ...opts }),
      (err) => err.code === 'eval_type_error'
        && err.message === `io.jwt.decode: operand 1 must be string but got ${type}`, type);
    assert.equal(rego({ query: 'x := io.jwt.decode(input.x)', input: JSON.stringify({ x }) }), '[]');
  }
});

test('a statically wrong operand or arity is a compile type error', () => {
  for (const query of ['x := io.jwt.decode(1)', 'x := io.jwt.decode()',
    'x := io.jwt.decode("a", "b", "c")']) {
    assert.throws(() => rego({ query }), (err) => err.code === 'rego_type_error', query);
  }
});
