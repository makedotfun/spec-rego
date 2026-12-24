// L095-annotations: METADATA blocks, their YAML, scopes, placement and redeclaration. Expected outcomes are OPA v1.23.0's.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { rego } from '../src/index.js';

const P = 'package test\n';
const value = (modules, query = 'data.test') => JSON.parse(rego({ modules, query }))[0].expressions[0].value;
const code = (modules, query = 'data.test') => {
  try {
    rego({ modules, query });
  } catch (error) {
    return [error.code, error.message];
  }
  return null;
};
const block = (...lines) => `# METADATA\n${lines.map((l) => `# ${l}`).join('\n')}\n`;
const ruleOf = (...lines) => `${P}${block(...lines)}p := rego.metadata.rule()\n`;
const ruleValue = (...lines) => value([ruleOf(...lines)]).p;

// These read an annotation back through rego.metadata, which L096-metadata builds on this leaf: skipped until it lands.
const unlanded = code([`${P}p := rego.metadata.rule()\n`])?.[1] === 'spec-rego: not implemented: L096-metadata';
const readsMetadata = { skip: unlanded && 'needs L096-metadata' };

test('a block above a rule is its rule-scope annotation', readsMetadata, () => {
  assert.deepEqual(ruleValue('title: T', 'description: D'), { description: 'D', scope: 'rule', title: 'T' });
  assert.deepEqual(value([`${P}p := rego.metadata.rule()\n`]).p, {});
});

test('the header: column one, METADATA, anything after it ignored by the trim only', () => {
  assert.equal(code([`${P}#METADATA\n# title: T\np := 1\n`]), null);
  assert.equal(code([`${P}  # METADATA\n# title: [\np := 1\n`]), null);
  assert.equal(code([`${P}# METADATA\n# title: [\np := 1\n`])[0], 'rego_parse_error');
  assert.equal(code([`${P}# metadata\n# title: [\np := 1\n`]), null);
});

test('blank and bad blocks are parse errors', () => {
  for (const text of ['# METADATA\n', '# METADATA\n# \n', '# METADATA\n# - a\n# - b\n', '# METADATA\n# title: a\n#  b: c\n']) {
    assert.equal(code([`${P}${text}p := 1\n`])[0], 'rego_parse_error', text);
  }
});

test('YAML scalars into string fields keep their text', readsMetadata, () => {
  assert.equal(ruleValue('title: 0x1F').title, '0x1F');
  assert.equal(ruleValue('title: 1e3').title, '1e3');
  assert.equal(ruleValue('title: yes').title, 'yes');
  assert.equal(ruleValue('title: 2001-01-01').title, '2001-01-01');
  assert.equal(ruleValue('title: |', '  a', '  b').title, 'a\nb\n');
  assert.equal(ruleValue('title: >-', '  a', '  b').title, 'a b');
  assert.equal(ruleValue('title: "a\\tb\\u00e9"').title, 'a\tbé');
  assert.equal(ruleValue('title: null').title, undefined);
});

test('a duplicated key, a mapping where a string goes, a bad field type', () => {
  for (const lines of [['title: a', 'title: b'], ['title: {a: b}'], ['organizations: a'], ['entrypoint: 1'], ['scope: x'], ['custom: 5']]) {
    assert.equal(code([ruleOf(...lines)])[0], 'rego_parse_error', lines.join('|'));
  }
});

test('entrypoint accepts the YAML 1.1 booleans, and needs document or package scope', readsMetadata, () => {
  const chain = (word) => value([`${P}${block(`entrypoint: ${word}`)}p := rego.metadata.chain()\n`]).p;
  assert.equal(chain('yes')[1].annotations.entrypoint, true);
  assert.equal(chain('off')[0].annotations.scope, 'rule');
  assert.equal(chain('off')[0].annotations.entrypoint, undefined);
  assert.equal(code([ruleOf('scope: rule', 'entrypoint: true')])[0], 'rego_parse_error');
  assert.equal(code([ruleOf('scope: document', 'entrypoint: true')]), null);
});

test('related_resources, authors, organizations', readsMetadata, () => {
  const v = ruleValue('related_resources:', '- https://a.b/c', '- ref: /x', '  description: D', 'authors:', '- A B <a@b.c>', '- name: N', 'organizations: [o, null]');
  assert.deepEqual(v.related_resources, [{ ref: 'https://a.b/c' }, { description: 'D', ref: '/x' }]);
  assert.deepEqual(v.authors, [{ email: 'a@b.c', name: 'A B' }, { name: 'N' }]);
  assert.deepEqual(v.organizations, ['o']);
  assert.equal(code([ruleOf('related_resources:', '- ""')])[0], 'rego_parse_error');
  assert.equal(code([ruleOf('authors:', '- ""')])[0], 'rego_parse_error');
});

test('schemas and compile are validated, not applied', readsMetadata, () => {
  const v = ruleValue('schemas:', '- input.a: schema.b', '- data.x[0]: {type: string, n: 1.5}', 'compile:', '  unknowns: [input.a]', '  mask_rule: data.x');
  assert.deepEqual(v.schemas, [{ path: ['input', 'a'], schema: ['schema', 'b'] }, { definition: { n: 1.5, type: 'string' }, path: ['data', 'x', '0'] }]);
  assert.equal(v.compile, undefined);
  assert.equal(code([ruleOf('schemas:', '- input.a: other.b')])[0], 'rego_parse_error');
  assert.equal(code([ruleOf('schemas:', '- input.a: 5')])[0], 'rego_parse_error');
  assert.deepEqual(code([ruleOf('schemas:', '- input[x]: {type: string}')]), ['rego_type_error', 'error getting key from value: var requires evaluation']);
});

test('custom and labels: numbers as Go writes them, keys that are not text', readsMetadata, () => {
  const v = ruleValue('custom:', '  a: [1, 2.5, 1e21, 1e-7, 100000, 1000000]', '  b: 9223372036854775808', 'labels:', '  x:', '    y:', '      1: z');
  assert.equal(JSON.stringify(v.custom.a), '[1,2.5,1e+21,1e-7,100000,1000000]');
  assert.equal(v.custom.b, -9223372036854775808);
  assert.deepEqual(v.labels, { x: { y: { 1: 'z' } } });
  assert.deepEqual(code([ruleOf('labels:', '  x:', '    y:', '      1.5: z')]), ['rego_compile_error', 'invalid labels annotation ast: interface conversion: json: unsupported value: jsontext: object member name must be a string after offset 2']);
});

test('scopes and where a block may sit', () => {
  assert.equal(code([`${block('scope: package')}${P}p := 1\n`]), null);
  assert.equal(code([`${P}${block('scope: package')}p := 1\n`])[0], 'rego_parse_error');
  assert.equal(code([`${block('scope: rule')}${P}p := 1\n`])[0], 'rego_parse_error');
  assert.equal(code([`${P}${block('title: x')}import data.x\np := 1\n`])[0], 'rego_parse_error');
  assert.equal(code([`${P}p := 1\n${block('title: x')}`])[0], 'rego_parse_error');
});

test('a package, document or subpackages block declared twice is a type error at the first one', () => {
  const two = (scope) => [`${block(`scope: ${scope}`)}${P}${scope === 'document' ? 'p := 1\n' : ''}`, `${block(`scope: ${scope}`)}${P}${scope === 'document' ? 'p := 2\n' : ''}`];
  assert.deepEqual(code(two('package')), ['rego_type_error', 'package annotation redeclared: module-0.rego:1']);
  assert.deepEqual(code([`${P}${block('scope: document')}p := 1\n${block('scope: document')}p := 2\n`.replace('p := 2', 'p := 3 if { false }')]), ['rego_type_error', 'document annotation redeclared: module-0.rego:2']);
  assert.deepEqual(code(two('subpackages')), ['rego_type_error', 'subpackages annotation redeclared: module-0.rego:1']);
});

test('a parse error comes before the compile errors of the stages that run first', () => {
  assert.equal(code([`${P}${block('title: [')}p := x\n`])[0], 'rego_parse_error');
});

test('annotation parsing and redeclaration precede conflicting rules and later unused declarations', () => {
  const doc = block('scope: document');
  const unused = 'p if {every x in [1] {true}}';
  for (const body of [unused, 'p := 1\np contains 1']) {
    assert.equal(code([P + block('authors: 1') + body])[0], 'rego_parse_error');
    assert.deepEqual(code([P + doc + doc + body]), ['rego_type_error', 'document annotation redeclared: module-0.rego:2']);
  }
  assert.deepEqual(code([P + doc + unused + '\n' + doc + 'p := 1 if {false}']), ['rego_compile_error', 'declared var x unused']);
  assert.deepEqual(code([P + block('schemas: [{"input[x]": {}}]') + unused]),
    ['rego_type_error', 'error getting key from value: var requires evaluation']);
});

test('inline schemas compile even without a metadata call, with nested keywords and loader messages', () => {
  const check = (definition) => code([P + block(`schemas: [{input: {${definition}}}]`) + 'p := 1']);
  const invalid = 'has a primitive type that is NOT VALID -- given: /wrong/ Expected valid values are:[array boolean integer number null object string]';
  for (const [schema, message] of [
    ['type: wrong', invalid],
    ['properties: {k: {items: {type: wrong}}}', invalid],
    ['type: [object, object]', 'object type is duplicated'],
    ['type: 4', 'Invalid type. Expected: type, given: string/Array Of Strings'],
    ['required: [x, x]', 'required items must be unique'],
    ['required: [1]', 'Invalid type. Expected: string, given: required'],
    ['required: x', 'required must be of an array'],
    ['enum: [1, 1.0]', 'enum items must be unique'],
    ['enum: [.nan]', 'json: unsupported value: NaN'],
    ['properties: []', 'Properties must be of type object'],
    ['additionalProperties: 1', 'Invalid type. Expected: boolean/Valid Schema, given: additionalProperties'],
    ['items: [3]', 'Invalid type. Expected: Valid Schema/Array Of Schemas, given: items'],
    ['not: 3', 'not must be of an object'],
    ['oneOf: {}', 'oneOf must be of an array'],
    ['minimum: x', 'minimum must be of a Number'],
    ['multipleOf: 0', 'multipleOf must be strictly greater than 0'],
    ['exclusiveMaximum: true', 'exclusiveMaximum cannot be used without maximum'],
    ['minLength: 1.2', 'minLength must be of an integer'],
    ['maxItems: -1', 'maxItems must be greater than or equal to 0'],
    ['minProperties: 5, maxProperties: 2', 'minProperties cannot be greater than maxProperties'],
    ['uniqueItems: 1', 'uniqueItems must be of a boolean'],
    ['dependencies: {a: [0]}', 'Dependency must be of type Schema Or Array Of Strings'],
  ]) assert.deepEqual(check(schema), ['rego_type_error', 'unable to compile the schema: ' + message], schema);
  assert.equal(check('type: [object, "null"], properties: {x: {type: integer}}, required: [x]'), null);
  assert.equal(check('items: [true, {type: boolean}], additionalItems: false'), null);
});

test('schema reference segments use AST spelling and preserve key conversion errors', readsMetadata, () => {
  const path = 'input[_][1+1][[1,2]][foo(x.y)][{3,2,2}]';
  const [s] = ruleValue(`schemas: [{"${path}": "schema.x[_]"}]`).schemas;
  assert.deepEqual(s.path, ['input', '_', 'plus(1, 1)', '[1, 2]', 'foo(x.y)', '{2, 3}']);
  assert.deepEqual(s.schema, ['schema', 'x', '_']);
  const comp = 'input[[(x+1)|x:=1;x>0]][[v|some v in [1,2]]]';
  const [ref] = ruleValue(`schemas: [{"${comp}": schema.x}]`).schemas;
  assert.deepEqual(ref.path, ['input', '[(x + 1) | assign(x, 1); gt(x, 0)]', '[v | some v in [1, 2]]']);
  for (const [key, why] of [['foo()', 'call requires evaluation'], ['x.y', 'illegal value: x.y'],
    ['[x]', 'var requires evaluation'], ['[x | x = 1]', 'arraycomprehension requires evaluation']]) {
    assert.deepEqual(code([ruleOf(`schemas: [{"input[${key}]": {}}]`)]),
      ['rego_type_error', 'error getting key from value: ' + why]);
  }
});

test('only JSON round trips reject non-finite floats, and timestamps are checked on serialization', readsMetadata, () => {
  assert.deepEqual(code([ruleOf('schemas: [{input: {enum: [.nan]}}]')]),
    ['rego_compile_error', 'invalid schema annotation ast: interface conversion: json: unsupported value: NaN']);
  const fields = block('custom: {n: .inf}', 'labels: {n: .nan}');
  const expr = '[rego.metadata.rule().scope, count(rego.metadata.rule().labels), is_number(rego.metadata.rule().custom.n)]';
  assert.deepEqual(value([P + fields + 'p := ' + expr]).p, ['rule', 1, true]);
  const bad = 'custom: {a: 2000-1-1T1:2:3+23:60}';
  assert.equal(code([P + block(bad) + 'p := 1']), null);
  assert.deepEqual(code([ruleOf(bad)]), ['rego_compile_error',
    'invalid custom annotation ast: interface conversion: json: error calling MarshalJSON for type *time.Time: timezone hour outside of range [0,23]']);
});

test('document paths retain null keys and stop before a non-scalar head key', () => {
  const d = block('scope: document');
  assert.deepEqual(value([P + d + 'p[null] := 1']).p, { null: 1 });
  assert.deepEqual(code([P + d + 'p[[1]] := 1\n' + d + 'p[[2]] := 1']),
    ['rego_type_error', 'document annotation redeclared: module-0.rego:2']);
});

test('a package without rules cannot absorb trailing blocks', () => {
  const header = block('title: first');
  for (const before of ['', '\n', '# c\n\n']) assert.equal(code([before + header + P]), null);
  for (const before of ['', header]) assert.equal(code([`${before}${P}\n\n${block('title: last')}`])[0], 'rego_parse_error');
});

test('package annotations use a commutative path hash and keep their declaring path', readsMetadata, () => {
  const a = block('title: first') + 'package a.b';
  const b = 'package b.a\np := rego.metadata.chain()';
  assert.deepEqual(code([a, block('title: second') + b]), ['rego_type_error', 'package annotation redeclared: module-0.rego:1']);
  assert.deepEqual(value([a, b], 'data.b.a.p')[1].path, ['a', 'b']);
  assert.equal(value([a, b.replace('b.a', 'b.a.a')], 'data.b.a.a.p').length, 1);
});

const schemaModule = (schema, rule = 'p := true') => P + block('schemas: ' + JSON.stringify([{ input: schema }])) + rule;
const diagnostic = (schema) => code([schemaModule(schema)])?.[1] ?? null;
const loader = 'unable to compile the schema: ';
const merge = 'type checking: unable to merge these schemas';

test('pattern keys observe quoting and nested repetition limits', () => {
  // Use an explicit YAML key for patterns longer than the simple-key limit.
  const pattern = (s) => code([schemaModule({}).replace('{}', "{patternProperties: {? '" + s + "': {}}}")])?.[1] ?? null;
  for (const s of ['a{1000}', '(a{500}){2}', '\\Q[a{1001}\\E', '[a{1001}]', '\\x{12345}']) assert.equal(pattern(s), null, s);
  assert.equal(pattern('(' + 'a'.repeat(3353) + '){1000}'), null);
  for (const s of ['(' + 'a'.repeat(3354) + '){1000}', 'a{1001}', 'a{1,1001}', '(a{500}){3}', '\\K', '[[:unknown:]]']) {
    assert.equal(pattern(s), loader + "Invalid regex pattern '" + s + "'");
  }
});

test('schema URLs validate escapes, resolve paths and decode pointer fragments', () => {
  for (const key of ['$ref', '$schema', '$id', 'id']) {
    assert.equal(diagnostic({ [key]: '%' }), loader + 'parse "%": invalid URL escape "%"');
  }
  assert.equal(diagnostic({ $ref: 'a/../x' }), loader + 'Reference /x must be canonical');
  assert.equal(diagnostic({ $ref: '#/a%20b/~1', 'a b': { '/': {} } }), null);
});

test('schema IDs are collected before resolving references, relative to the parent ID', () => {
  const duplicate = { x: { $id: '#z' }, y: { $id: '#z' } };
  assert.equal(diagnostic({ definitions: duplicate }), loader + 'Reference already exists: "#z"');
  assert.equal(diagnostic({ $ref: '#/x', a: { $id: '#/x' }, enum: [duplicate] }), null);
  assert.equal(diagnostic({ $id: 'dir/main', $ref: 'child', a: { $id: './child' } }), null);
});

test('pointer diagnostics depend on the container and a signed, bounded array index', () => {
  const lookup = (a, token) => diagnostic({ a, $ref: '#/a/' + token });
  assert.equal(lookup([{}], '+0'), null);
  assert.equal(lookup([{}], 'x'), loader + "Invalid array index 'x'");
  assert.equal(lookup([{}], '01'), loader + "Out of bound array[0,1] index '1'");
  assert.equal(lookup(true, 'x'), loader + "Invalid token reference 'x'");
});

test('allOf resolves references and parses its merged schema, skipping only untyped anyOf wrappers', () => {
  const a = { type: 'string' };
  const b = { type: 'number' };
  const conflict = { allOf: [a, b] };
  for (const schema of [{ allOf: [conflict] }, { $ref: '#/x', x: conflict }, { allOf: [{ $ref: '#/x' }, b], x: a },
    { allOf: [{ anyOf: [{}] }, a, b] }, { allOf: [{ ...a, anyOf: [{}] }, b] }]) {
    assert.equal(diagnostic(schema), merge + ': type mismatch: string and number');
  }
});

test('item merges compare corresponding types, and empty items imply no array', () => {
  const item = { type: 'string' };
  const items = { items: [item, item] };
  assert.equal(diagnostic({ allOf: [items, { items: [item, { type: 'number' }] }] }), merge);
  assert.equal(diagnostic({ allOf: [items, { items: item }] }), null);
  assert.equal(diagnostic({ allOf: [{ items: [] }, {}] }), null);
  assert.equal(diagnostic({ allOf: [item, { items: [] }] }), merge + ': type mismatch: string and Undefined');
});

test('only a shared structural type makes the root another merge operand', () => {
  const allOf = [{ type: 'number' }];
  assert.equal(diagnostic({ type: [], allOf }), null);
  assert.equal(diagnostic({ type: 'number', properties: { a: {} }, allOf }), null);
  assert.equal(diagnostic({ type: ['string', 'object'], allOf: [{ type: 'object' }] }),
    merge + ': type mismatch: object and [string,object]');
});

test('invalid schemas precede their rule body and the query, after module safety and earlier rules', () => {
  const source = (rule) => schemaModule({ required: 3 }, rule);
  const expected = ['rego_type_error', loader + 'required must be of an array'];
  for (const query of ['missing()', 'count(3)', 'u', 'x:=1; x:=2']) assert.deepEqual(code([source()], query), expected);
  assert.deepEqual(code([source('p := count(3)')]), expected);
  assert.equal(code([source('p := bad()')])[1], 'undefined function bad');
  assert.equal(code([source('p := u')])[1], 'var u is unsafe');
  assert.equal(code([P + 'q := count(3)\n' + source().slice(P.length)])[1], 'count: invalid argument(s)');
});
