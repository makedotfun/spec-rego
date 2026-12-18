// Inline schema diagnostics in OPA v1/ast/{check,compile,schema}.go (Apache-2.0, Copyright The OPA Authors).
// Keyword order and messages follow internal/gojsonschema/{schema,schemaType,locales}.go
// (Apache-2.0, Copyright 2015 xeipuuv). The loader consumes JSON, not native YAML values.
// Repeat limits follow Go regexp/syntax/parse.go (BSD-3-Clause, Copyright The Go Authors).

import { CODES, regoError } from '../../core/errors.js';
import { isNumber, isObject, keyOf } from '../../core/value.js';
import { roundTrip } from './json-marshal.js';
import { checkMerges, fail, reference, schemaPool, schemaUrl } from './schema-graph.js';
import { packagePath, rulePath } from './set.js';
import { genericValue } from './value.js';
import { ConversionError, formatJsonFloat } from './value-text.js';

const TYPES = ['array', 'boolean', 'integer', 'number', 'null', 'object', 'string'];
const invalid = (expected, given) => fail(`Invalid type. Expected: ${expected}, given: ${given}`);
const isSchema = (v) => typeof v === 'boolean' || isObject(v);
const asList = (v) => Array.isArray(v) ? v : [v];

function stringAt(m, key) {
  if (m.has(key) && typeof m.get(key) !== 'string') invalid('string', key);
  return m.get(key);
}

function listAt(m, key) {
  if (!m.has(key)) return [];
  if (!Array.isArray(m.get(key))) fail(`${key} must be of an array`);
  return m.get(key);
}

function unique(m, key) {
  const seen = new Set();
  for (const item of listAt(m, key)) {
    if (key === 'required' && typeof item !== 'string') invalid('string', key);
    const id = keyOf(item);
    if (seen.has(id)) fail(`${key} items must be unique`);
    seen.add(id);
  }
}

function checkTypes(value) {
  const seen = new Set();
  for (const t of asList(value)) {
    if (typeof t !== 'string') invalid('type', 'string/Array Of Strings');
    if (!TYPES.includes(t)) {
      fail(`has a primitive type that is NOT VALID -- given: /${t}/ Expected valid values are:[${TYPES.join(' ')}]`);
    }
    if (seen.has(t)) fail(`${t} type is duplicated`);
    seen.add(t);
  }
}

function sizes(m, unit) {
  const low = 'min' + unit;
  const high = 'max' + unit;
  const bounds = new Map();
  for (const k of [low, high]) {
    if (!m.has(k)) continue;
    const v = m.get(k);
    if (!isNumber(v) || !/^-?\d+$/.test(v.text) || BigInt.asIntN(64, BigInt(v.text)) !== BigInt(v.text)) {
      fail(`${k} must be of an integer`);
    }
    const n = BigInt(v.text);
    if (n < 0n) fail(`${k} must be greater than or equal to 0`);
    bounds.set(k, n);
  }
  if (unit !== 'Items' && bounds.get(low) > bounds.get(high)) fail(`${low} cannot be greater than ${high}`);
}

function numeric(m, draft) {
  if (m.has('multipleOf')) {
    const factor = m.get('multipleOf');
    if (!isNumber(factor)) invalid('Number', 'multipleOf');
    if (Number(factor.text) <= 0) fail('multipleOf must be strictly greater than 0');
  }
  for (const bound of ['minimum', 'maximum']) {
    if (m.has(bound) && !isNumber(m.get(bound))) fail(`${bound} must be of a Number`);
    const exclusive = 'exclusive' + bound[0].toUpperCase() + bound.slice(1);
    if (!m.has(exclusive)) continue;
    const v = m.get(exclusive);
    if (typeof v === 'boolean' && (draft === 4 || draft === Infinity)) {
      if (!m.has(bound)) fail(`${exclusive} cannot be used without ${bound}`);
    } else if (draft === 4 || !isNumber(v)) {
      invalid(draft === 4 ? 'boolean' : draft === Infinity ? 'boolean/number' : 'number', exclusive);
    }
  }
}

// Go regexp/syntax/parse.go (BSD-3-Clause, Copyright The Go Authors) limits
// compiled size and the product of nested counted repeats. Ignore escaped
// punctuation and classes when looking for a repeat or a group boundary.
const maxSize = Math.floor((128 << 20) / 40);

function repeatedSize(width, low, high) {
  if (high === '') return low ? width * low + 1 : width + 2;
  const n = Number(high ?? low);
  return Math.max(1, width * n + n - low);
}

function checkRepeats(js) {
  const stack = [];
  let group = { size: 0, peak: 1 };
  let width = 0;
  let factor = 1;
  const tokens = /\\x\{[0-9a-fA-F]+\}|\\.|\[(?:\\.|[^\]\\])*\]|\{(0|[1-9]\d*)(?:,(0|[1-9]\d*|))?\}|\(\?:|./gsu;
  for (const [token, low, high] of js.matchAll(tokens)) {
    if (low !== undefined) {
      const n = Number(high || low);
      if (n < Number(low) || n * factor > 1000) throw new SyntaxError();
      group.peak = Math.max(group.peak, n * factor);
      group.size -= width;
      width = repeatedSize(width, Number(low), high);
    } else if (token.startsWith('(')) {
      stack.push(group);
      if (stack.length >= 1000) throw new SyntaxError();
      group = { size: token === '(' ? 2 : 0, peak: 1 };
      continue;
    } else if (token === ')') {
      factor = group.peak;
      width = Math.max(1, group.size);
      group = stack.pop();
      group.peak = Math.max(group.peak, factor);
    } else {
      factor = 1;
      width = token === '*' ? 2 : 1;
    }
    group.size += width;
    if (group.size > maxSize) throw new SyntaxError();
  }
}

const POSIX = new Set('alnum alpha ascii blank cntrl digit graph lower print punct space upper word xdigit'.split(' '));

// Only syntax is checked. Literal runs and capture names need no match semantics.
function patternKey(pattern) {
  try {
    const js = pattern.replace(/\\Q([\s\S]*?)(?:\\E|$)|\\[\s\S]/g, (token, literal) => {
      if (literal !== undefined) return 'x'.repeat([...literal].length);
      return token;
    }).replace(/\(\?P?<\w+>/g, '(').replace(/\(\?[imsU-]+\)/g, '').replace(/\(\?[imsU-]+:/g, '(?:');
    const syntax = js.replace(/\\\\|\\[0-7]{2,3}/g, 'x');
    if (/\(\?(?:[!=]|<[!=])|\\[1-9a-zA-Z]/.test(syntax.replace(/\\[abfnrtvABzdswDSWxpP]/g, ''))) throw new SyntaxError();
    for (const [, name] of syntax.matchAll(/\[:\^?(\w+):\]/g)) if (!POSIX.has(name)) throw new SyntaxError();
    if (js.length > maxSize || js.includes('{') || js.includes('(')) checkRepeats(js);
    new RegExp(js);
  } catch {
    fail(`Invalid regex pattern '${pattern}'`);
  }
}

function members(m, key, ctx) {
  if (!m.has(key)) return;
  const v = m.get(key);
  if (!isObject(v)) {
    if (key === 'definitions') invalid('Array Of Schemas', key);
    if (key === 'patternProperties') invalid('Valid Schema', key);
    fail(`${key === 'properties' ? 'Properties' : key} must be of type object`);
  }
  for (const [k, child] of v.entries()) {
    if (key === 'patternProperties') patternKey(k);
    if (key === 'definitions' && !isSchema(child)) invalid('Array Of Schemas', key);
    if (key === 'dependencies' && !isSchema(child)) {
      if (Array.isArray(child) && child.every((x) => typeof x === 'string')) continue;
      fail('Dependency must be of type Schema Or Array Of Strings');
    }
    parse(child, ctx);
  }
}

function additional(m, key, ctx) {
  if (!m.has(key)) return;
  const v = m.get(key);
  if (typeof v === 'boolean') return;
  if (!isObject(v)) invalid('boolean/Valid Schema', key);
  parse(v, ctx);
}

function children(m, ctx) {
  members(m, 'properties', ctx);
  additional(m, 'additionalProperties', ctx);
  members(m, 'patternProperties', ctx);
  if (ctx.draft >= 6 && m.has('propertyNames')) {
    if (!isSchema(m.get('propertyNames'))) invalid('Valid Schema', 'patternProperties');
    parse(m.get('propertyNames'), ctx);
  }
  members(m, 'dependencies', ctx);
  if (m.has('items')) {
    for (const child of asList(m.get('items'))) {
      if (!isSchema(child)) invalid('Valid Schema/Array Of Schemas', 'items');
      parse(child, ctx);
    }
  }
  additional(m, 'additionalItems', ctx);
}

function constraints(m, ctx) {
  numeric(m, ctx.draft);
  sizes(m, 'Length');
  stringAt(m, 'pattern');
  stringAt(m, 'format');
  sizes(m, 'Properties');
  unique(m, 'required');
  sizes(m, 'Items');
  if (m.has('uniqueItems') && typeof m.get('uniqueItems') !== 'boolean') fail('uniqueItems must be of a boolean');
  if (ctx.draft >= 6 && m.has('contains')) parse(m.get('contains'), ctx);
  unique(m, 'enum');
  for (const key of ['oneOf', 'anyOf', 'allOf']) {
    for (const child of listAt(m, key)) parse(child, ctx);
  }
  for (const key of ctx.draft >= 7 ? ['not', 'if', 'then', 'else'] : ['not']) {
    if (!m.has(key)) continue;
    if (!isSchema(m.get(key))) fail(`${key} must be of an object`);
    parse(m.get(key), ctx);
  }
}

function parse(m, ctx) {
  if (typeof m === 'boolean' && ctx.draft >= 6) return;
  if (!isObject(m)) fail('Expected: Valid Schema, given: Invalid JSON');
  if (ctx.seen.has(m)) return;
  ctx.seen.add(m);
  const id = stringAt(m, ctx.draft === 4 || (ctx.draft === Infinity && m.has('id')) ? 'id' : '$id');
  if (id !== undefined) schemaUrl(id);
  members(m, 'definitions', ctx);
  stringAt(m, 'title');
  stringAt(m, 'description');
  const ref = stringAt(m, '$ref');
  if (ref !== undefined) {
    const target = reference(m, ref, ctx);
    if (target !== undefined) parse(target, ctx);
    return;
  }
  if (m.has('type')) checkTypes(m.get('type'));
  children(m, ctx);
  constraints(m, ctx);
}

function load(definition) {
  let root;
  try {
    root = genericValue(roundTrip(definition), formatJsonFloat);
  } catch (e) {
    if (!(e instanceof ConversionError)) throw e;
    fail(e.message.replace(/^ast: interface conversion: /, ''));
  }
  if (root.has('$schema') && typeof root.get('$schema') !== 'string') fail('$schema must be of type string');
  const uri = schemaUrl(root.get('$schema') ?? '');
  const detected = /^http:\/\/json-schema\.org\/draft-0([467])\/schema$/.exec(uri.text);
  const pool = schemaPool(root);
  parse(root, { ...pool, draft: detected ? Number(detected[1]) : Infinity, seen: new Set() });
  checkMerges(root, pool.refs);
}

// The annotations of a rule, in getRuleAnnotation order. An external schema is ignored without --schema.
function applying(set, mod, rule) {
  const pkg = packagePath(mod);
  return [...set.tree.ancestors(pkg), set.byPackageOf(pkg), ...set.documentOf(rulePath(mod, rule)),
    ...(set.byRule.get(rule) ?? [])].filter(Boolean);
}

export function checkSchemaPaths(program) {
  const set = program.annotationSet;
  if (!set?.hasSchemas) return;
  const checked = new Set();
  const modules = program.modules.map((mod, i) => [`module-${i}.rego`, mod]);
  modules.sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  for (const [file, mod] of modules) {
    for (const rule of mod.rules) {
      for (const a of applying(set, mod, rule)) {
        for (const s of a.schemas) {
          if (s.definition === undefined || checked.has(s)) continue;
          try {
            load(s.definition);
            if (s.error) throw regoError(CODES.type, `error getting key from value: ${s.error}`);
          } catch (error) {
            throw Object.assign(error, { at: { file, row: rule.line } });
          }
          checked.add(s);
        }
      }
    }
  }
}
