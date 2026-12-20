import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';
import { formatCompact } from '../src/builtins/json-marshal-options.js';
import { objectOf } from '../src/core/value.js';
import { builtinOf } from '../src/core/registry.js';

const format = (text, prefix = '>', indent = '  ') => formatCompact(text, { prefix, indent });

test('preserve empty collections, numeric lexemes and prefix every line', () => {
  assert.equal(format('[1e+40,{"a":[]},{}]'), '>[\n>  1e+40,\n>  {\n>    "a": []\n>  },\n>  {}\n>]');
  assert.equal(format('null'), '>null');
  assert.equal(format('[]'), '>[]');
});

test('empty indentation is meaningful', () => {
  assert.equal(format('{"n":1}', '', ''), '{\n"n": 1\n}');
  assert.equal(format('[9007199254740993]', '#', ''), '#[\n#9007199254740993\n#]');
});

test('escaped quotes, backslashes and punctuation inside strings are data', () => {
  const value = JSON.stringify('":,[{}]"/\\');
  const text = '{' + value + ':[' + value + ']}';
  assert.equal(format(text, '', '\t'), '{\n\t' + value + ': [\n\t\t' + value + '\n\t]\n}');
});

test('bad options report both the option name and the actual operand type', () => {
  const call = (opts) => builtinOf('json.marshal_with_options').fn([null, objectOf(opts)]);
  assert.throws(() => call([['pretty', 'yes']]), /key "pretty" failed cast to bool/u);
  assert.throws(() => call([['indent', ''], ['prefix', true]]), /operand 1 must be string but got boolean/u);
  assert.throws(() => call([[false, '']]), /failed to stringify key false at index 0/u);
});

test('a strict query rejects unknown keys', () => {
  const query = 'x = json.marshal_with_options(null, {"p": "!"})';
  assert.throws(() => rego({ query, strict: true }), {
    code: 'eval_type_error',
    message: 'json.marshal_with_options: operand 2 object contained unknown key "p"',
  });
});

test('use the same character escapes as json.marshal', () => {
  const call = builtinOf('json.marshal_with_options').fn;
  const value = objectOf([['<tag>', ['a,b', false, objectOf()]]]);
  const compact = builtinOf('json.marshal').fn([value]);
  const opts = (...pairs) => objectOf(pairs);
  assert.equal(call([value, opts(['indent', '  '], ['pretty', false])]), compact);
  assert.equal(call([value, opts(['prefix', '# '])]), format(compact, '# ', '\t'));
  assert.equal(call([value, opts(['indent', ''])]), format(compact, '', ''));
  assert.equal(call([value, opts(['pretty', true])]), format(compact, '', '\t'));
});
