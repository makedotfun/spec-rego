// L071-urlquery: Go net/url behavior through rego(), pinned to OPA v1.23.0.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { rego } from '../src/index.js';

const run = (query, options = {}) => rego({ query, input: '{}', ...options });
const bindings = (query, options) => JSON.parse(run(query, options)).map((row) => row.bindings ?? {});
const value = (query, options) => bindings(query, options)[0].x;
const call = (name, input) => value(`x := urlquery.${name}(input)`, { input: JSON.stringify(input) });

function fails(query, code, message, options = {}) {
  assert.throws(() => run(query, { ...options, strict: true }), (error) => {
    assert.deepEqual([error.name, error.code, error.message], ['RegoError', code, message]);
    return true;
  });
  if (code.startsWith('eval_')) assert.equal(run(query, { ...options, strict: false }), '[]');
}

test('all 11 OPA conformance examples compare their bindings as unordered rows', () => {
  const path = join(dirname(fileURLToPath(import.meta.url)), '..', 'examples', 'L071-urlquery.json');
  const cases = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(cases.length, 11);
  for (const example of cases) {
    const actual = JSON.parse(rego(example)).map((row) => row.bindings ?? {});
    assert.deepEqual(new Set(actual.map(JSON.stringify)), new Set(example.expect.result.map(JSON.stringify)), example.id);
  }
});

test('encode escapes every ASCII byte class, leaving exactly the Go query unreserved characters', () => {
  const ascii = Array.from({ length: 128 }, (_, byte) => String.fromCharCode(byte)).join('');
  const safe = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_.~';
  const expected = [...ascii].map((ch) => {
    if (safe.includes(ch)) return ch;
    return ch === ' ' ? '+' : `%${ch.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`;
  }).join('');
  assert.equal(call('encode', ascii), expected);
  assert.equal(call('decode', expected), ascii);
  assert.equal(call('encode', " !'()*+/%?&=:#[]@;$,\"\\"), '+%21%27%28%29%2A%2B%2F%25%3F%26%3D%3A%23%5B%5D%40%3B%24%2C%22%5C');
  assert.equal(call('encode', ''), '');
});

test('UTF-8 encoding, code point boundaries and Unicode normalization are exact', () => {
  const text = '\u007f\u0080\u07ff\u0800\ud7ff\ue000\uffff\u{10000}\u{10ffff}';
  const escaped = '%7F%C2%80%DF%BF%E0%A0%80%ED%9F%BF%EE%80%80%EF%BF%BF%F0%90%80%80%F4%8F%BF%BF';
  assert.equal(call('encode', text), escaped);
  assert.equal(call('decode', escaped), text);
  assert.equal(call('encode', 'é e\u0301 中文😀'), '%C3%A9+e%CC%81+%E4%B8%AD%E6%96%87%F0%9F%98%80');
  assert.equal(call('decode', 'é+e%cc%81+中文%F0%9f%98%80'), 'é e\u0301 中文😀');
  assert.equal(call('decode', '%EF%BB%BFhello'), '\ufeffhello');
});

test('decode translates plus once and accepts either hex case without interpreting URI delimiters', () => {
  assert.equal(call('decode', '+%20%2B%2b%2520'), '  ++%20');
  assert.equal(call('decode', 'a=b&c;d?e#f/\\'), 'a=b&c;d?e#f/\\');
  assert.equal(call('decode', ''), '');
  assert.deepEqual(bindings('urlquery.encode("a b", x)'), [{ x: 'a+b' }]);
  assert.deepEqual(bindings('urlquery.decode("a+b", "wrong")'), []);
});

test('every percent byte is valid syntax; invalid UTF-8 replaces each individual bad byte', () => {
  for (let byte = 0; byte < 256; byte += 1) {
    const escaped = `%${byte.toString(16).padStart(2, '0')}`;
    assert.equal(call('decode', escaped), byte < 128 ? String.fromCharCode(byte) : '\ufffd', escaped);
  }
  const cases = [
    ['%C0%AF', '\ufffd\ufffd'], ['%C1%BF', '\ufffd\ufffd'], ['%C2', '\ufffd'],
    ['%E2%82', '\ufffd\ufffd'], ['%F0%9F%98', '\ufffd\ufffd\ufffd'],
    ['%E0%80%AF', '\ufffd\ufffd\ufffd'], ['%ED%A0%80', '\ufffd\ufffd\ufffd'],
    ['%F0%80%80%AF', '\ufffd\ufffd\ufffd\ufffd'], ['%F4%90%80%80', '\ufffd\ufffd\ufffd\ufffd'],
    ['%F5%80%80%80', '\ufffd\ufffd\ufffd\ufffd'], ['%FF%C3%A9%80', '\ufffdé\ufffd'],
    ['%E2(%A1', '\ufffd(\ufffd'], ['%C2+%A0', '\ufffd \ufffd'], ['%E2é%82%AC', '\ufffdé\ufffd\ufffd'],
  ];
  for (const [escaped, expected] of cases) assert.equal(call('decode', escaped), expected, escaped);
  assert.deepEqual(call('decode_object', 'x=%E2%82&%FF=%FE'), { x: ['\ufffd\ufffd'], '\ufffd': ['\ufffd'] });
});

test('decode_object groups raw byte keys before projecting invalid UTF-8 into JSON strings', () => {
  assert.deepEqual(call('decode_object', '%FF=a&%FE=b&%FF=c'), { '\ufffd': ['a', 'c'] });
  assert.deepEqual(call('decode_object', '%EF%BF%BD=valid&%FF=bad'), { '\ufffd': ['bad'] });
});

test('decode reports the first malformed escape with Go byte truncation and Go quoting', () => {
  const cases = [
    ['%', '"%"'], ['%1', '"%1"'], ['%zzrest', '"%zz"'], ['%1g', '"%1g"'],
    ['%g0', '"%g0"'], ['%+0', '"%+0"'], ['abc%zz%qq', '"%zz"'],
    ['%A\n', '"%A\\n"'], ['%\u0000x', '"%\\x00x"'], ['%é', '"%é"'],
    ['%aé', '"%a\\xc3"'], ['%😀', '"%\\xf0\\x9f"'],
    ['%"\\', '"%\\"\\\\"'],
  ];
  for (const [input, quoted] of cases) {
    fails('x := urlquery.decode(input)', 'eval_builtin_error', `urlquery.decode: invalid URL escape ${quoted}`, {
      input: JSON.stringify(input),
    });
  }
});

test('encode_object sorts original keys by UTF-8 bytes and preserves array value order and duplicates', () => {
  const input = { z: ['last', '', 'first', 'last'], a: 'one', 'a b': 'x+y', '!': '&=', '': '' };
  assert.equal(call('encode_object', input), '=&%21=%26%3D&a=one&a+b=x%2By&z=last&z=&z=first&z=last');
  assert.equal(call('encode_object', { '\u{10000}': 'four', '\ue000': 'three', 'é': 'two', a: 'one' }),
    'a=one&%C3%A9=two&%EE%80%80=three&%F0%90%80%80=four');
  assert.equal(call('encode_object', { '10': 'ten', '2': 'two' }), '10=ten&2=two');
  assert.equal(call('encode_object', {}), '');
  assert.equal(call('encode_object', { missing: [], kept: '', z: [] }), 'kept=');
});

test('encode_object also accepts sets of strings, omits empty collections and handles empty strings', () => {
  assert.equal(value('x := urlquery.encode_object({"b": {"z", "a", "a"}, "a": ["z", "a"], "c": set()})'),
    'a=z&a=a&b=a&b=z');
  assert.equal(value('x := urlquery.encode_object({"": {""}, "a": [], "b": set()})'), '=');
  assert.equal(value('x := urlquery.encode_object({"q": {"😀", "é", "a"}})'), 'q=a&q=%C3%A9&q=%F0%9F%98%80');
});

test('runtime non-string keys use ast.JSON text before escaping, including composite keys', () => {
  const cases = [[null, 'null'], [true, 'true'], [2, '2'], [[1, 'a'], '%5B1%2C%22a%22%5D'],
    [{ b: 2, a: 1 }, '%7B%22a%22%3A1%2C%22b%22%3A2%7D']];
  for (const [key, escaped] of cases) {
    assert.equal(value('x := urlquery.encode_object({input: "v"})', { input: JSON.stringify(key) }), `${escaped}=v`);
  }
  assert.equal(value('x := urlquery.encode_object({input: "v"}) with input as {"a", "b"}'), '%5B%22a%22%2C%22b%22%5D=v');
  assert.equal(value('x := urlquery.encode_object({input: "v"}) with input as {"a": {"x", "y"}}'),
    '%7B%22a%22%3A%5B%22x%22%2C%22y%22%5D%7D=v');
  assert.equal(value('x := urlquery.encode_object({input: "v"}) with input as {[1], {"x": "y"}}'),
    '%5B%5B1%5D%2C%7B%22x%22%3A%22y%22%7D%5D=v');
});

test('encode_object JSON conversion preserves numeric spelling and escapes HTML and line separators', () => {
  for (const [input, escaped] of [['1.0', '1.0'], ['1e0', '1e0'], ['-0', '-0'], ['1E+02', '1E%2B02']]) {
    assert.equal(value('x := urlquery.encode_object({input: "v"})', { input }), `${escaped}=v`);
  }
  assert.equal(value('x := urlquery.encode_object({input: "v"})', { input: JSON.stringify({ '<>&': '\u2028\u2029' }) }),
    '%7B%22%5Cu003c%5Cu003e%5Cu0026%22%3A%22%5Cu2028%5Cu2029%22%7D=v');
  assert.equal(value('x := urlquery.encode_object({input.key: input.value, "1": "good"})', {
    input: '{"key":1,"value":42}', strict: true,
  }), '1=good');
});

test('encode_object rejects every non-string scalar, object and nested element with its one operand error', () => {
  const invalid = [1, false, true, null, {}, { a: 'b' }, [1], [false], [null], [[]], [["a"]], [{}], ['a', 1]];
  const message = 'urlquery.encode_object: operand 1 values must be string, array[string], or set[string]';
  for (const bad of invalid) {
    fails('x := urlquery.encode_object(input)', 'eval_type_error', message, { input: JSON.stringify({ key: bad }) });
  }
  for (const bad of [1, false, null, [], {}]) {
    fails('x := urlquery.encode_object({"key": {input}})', 'eval_type_error', message, { input: JSON.stringify(bad) });
  }
});

test('decode_object groups repeated decoded keys and splits only the first equals sign', () => {
  assert.deepEqual(call('decode_object', 'b=3&a=one&a=two&a=&a&b=4'), { a: ['one', 'two', '', ''], b: ['3', '4'] });
  assert.deepEqual(call('decode_object', 'a=b=c&=empty&bare&&='), { '': ['empty', ''], a: ['b=c'], bare: [''] });
  assert.deepEqual(call('decode_object', '&&a=1&&b=2&&'), { a: ['1'], b: ['2'] });
  assert.deepEqual(call('decode_object', ''), {});
  assert.deepEqual(call('decode_object', '&&&'), {});
  assert.deepEqual(call('decode_object', 'a+b=c+d&a%20b=e%2Bf&%61+b=%2520'), { 'a b': ['c d', 'e+f', '%20'] });
  assert.deepEqual(call('decode_object', '?a=1#f&%3B=%3B&unicode=中😀'), { '?a': ['1#f'], ';': [';'], unicode: ['中😀'] });
});

test('decode_object returns no partial results on semicolons or invalid key/value escapes', () => {
  const cases = [
    ['a=1;b=2', 'invalid semicolon separator in query'], ['a=1&b=2;c=3&d=4', 'invalid semicolon separator in query'],
    [';', 'invalid semicolon separator in query'], ['a=%zz&b=ok', 'invalid URL escape "%zz"'],
    ['ok=1&%zz=bad&other=2', 'invalid URL escape "%zz"'], ['a=%&b=%zz', 'invalid URL escape "%"'],
    ['%zz=%qq', 'invalid URL escape "%zz"'], ['a=%zz&b=%qq', 'invalid URL escape "%zz"'],
    ['a=%zz&b=2;c=3', 'invalid semicolon separator in query'], ['a=1;b=2&c=%zz', 'invalid semicolon separator in query'],
    ['a=%zz;bad', 'invalid semicolon separator in query'], ['a=%aé', 'invalid URL escape "%a\\xc3"'],
  ];
  for (const [input, message] of cases) {
    fails('x := urlquery.decode_object(input)', 'eval_builtin_error', `urlquery.decode_object: ${message}`, {
      input: JSON.stringify(input),
    });
  }
});

test('decode_object enforces the Go query parameter limit before parsing any segment', () => {
  assert.deepEqual(call('decode_object', '&'.repeat(9999)), {});
  assert.equal(call('decode_object', Array(10000).fill('a=x').join('&')).a.length, 10000);
  for (const input of ['&'.repeat(10000), `%zz;${'&'.repeat(10000)}`]) {
    fails('x := urlquery.decode_object(input)', 'eval_builtin_error',
      'urlquery.decode_object: number of URL query parameters exceeded limit', { input: JSON.stringify(input) });
  }
});

test('runtime wrong operand types for all four builtins have exact strict errors and loose undefined', () => {
  for (const name of ['encode', 'decode', 'decode_object', 'encode_object']) {
    const wanted = name === 'encode_object' ? 'object' : 'string';
    const wrong = [[null, 'null'], [true, 'boolean'], [1, 'number'], [[], 'array']];
    wrong.push(wanted === 'object' ? ['', 'string'] : [{}, 'object']);
    for (const [input, type] of wrong) {
      fails(`x := urlquery.${name}(input)`, 'eval_type_error',
        `urlquery.${name}: operand 1 must be ${wanted} but got ${type}`, { input: JSON.stringify(input) });
    }
    fails(`x := urlquery.${name}(input.v) with input.v as set()`, 'eval_type_error',
      `urlquery.${name}: operand 1 must be ${wanted} but got set`);
  }
});

test('known wrong operand types are compile errors and missing operands stay undefined even in strict mode', () => {
  for (const name of ['encode', 'decode', 'decode_object', 'encode_object']) {
    fails(`x := urlquery.${name}(1)`, 'rego_type_error', `urlquery.${name}: invalid argument(s)`);
    assert.equal(run(`x := urlquery.${name}(input.missing)`, { strict: true }), '[]');
  }
  fails('x := urlquery.encode_object({1: "v"})', 'rego_type_error', 'urlquery.encode_object: invalid argument(s)');
  fails('x := urlquery.encode_object({"x": 1})', 'rego_type_error', 'urlquery.encode_object: invalid argument(s)');
});

test('loose errors permit default fallback; strict errors propagate through a rule', () => {
  const modules = ['package u\ndefault p := "fallback"\np := urlquery.decode(input)'];
  const options = { modules, input: '"%zz"' };
  assert.equal(value('x := data.u.p', options), 'fallback');
  assert.throws(() => run('x := data.u.p', { ...options, strict: true }), (error) => {
    assert.deepEqual([error.code, error.message], ['eval_builtin_error', 'urlquery.decode: invalid URL escape "%zz"']);
    return true;
  });
});
