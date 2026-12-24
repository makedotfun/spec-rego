// Local schema IDs, scoped references and JSON pointers. Based on OPA internal/gojsonschema/schemaPool.go,
// gojsonreference/reference.go and gojsonpointer/pointer.go (Apache-2.0, Copyright 2015 xeipuuv).
// Schema merging follows OPA v1/ast/compile.go (Apache-2.0, Copyright The OPA Authors).
// URL diagnostics follow Go net/url (BSD-3-Clause, Copyright The Go Authors).

import { CODES, regoError } from '../../core/errors.js';
import { quote } from '../../core/text.js';
import { isObject } from '../../core/value.js';
import { readUrl } from './url.js';

export const fail = (message) => { throw regoError(CODES.type, `unable to compile the schema: ${message}`); };

function urlError(text) {
  const main = text.split('#')[0];
  const inFragment = readUrl(main) !== null;
  const raw = inFragment ? text : main;
  const bad = (why) => fail(`parse ${quote(raw)}: ${why}`);
  if (/[\x00-\x1f\x7f]/.test(main)) bad('net/url: invalid control character in URL');
  if (main.startsWith(':')) bad('missing protocol scheme');
  const part = inFragment ? text.slice(main.length + 1) : main.split('?')[0];
  const escape = /%(?![\da-f]{2}).{0,2}/is.exec(part);
  if (escape) bad('invalid URL escape ' + quote(escape[0]));
  const host = /^(?:[a-z][\w+.-]*:)?\/\/([^/?]*)/i.exec(main)?.[1];
  if (host === undefined) bad('first path segment in URL cannot contain colon');
  if (host.includes('[') && !host.includes(']')) bad("missing ']' in host");
  const encoded = /%(?!25)[0-7][0-9a-f]/i.exec(host.slice(host.lastIndexOf('@') + 1));
  if (encoded) bad('invalid URL escape ' + quote(encoded[0]));
  const port = /:[^:]*$/.exec(host);
  if (port) bad(`invalid port ${quote(port[0])} after host`);
  const invalid = /[\s|\\^{}`]/.exec(host);
  if (invalid) bad(`invalid character ${quote(invalid[0])} in host name`);
  bad('invalid host');
}

export const schemaUrl = (text, base) => readUrl(text, base) ?? urlError(text);

function arrayIndex(token, length) {
  const n = /^[+-]?\d+$/.test(token) ? BigInt(token) : null;
  if (n === null || BigInt.asIntN(64, n) !== n) fail(`Invalid array index '${token}'`);
  if (n < 0 || n >= length) fail(`Out of bound array[0,${length}] index '${n}'`);
  return Number(n);
}

function pointer(value, fragment) {
  if (!fragment.startsWith('/')) return value;
  for (const token of fragment.slice(1).split('/')) {
    if (isObject(value)) {
      const key = token.replaceAll('~1', '/').replaceAll('~0', '~');
      if (!value.has(key)) fail(`Object has no key '${key}'`);
      value = value.get(key);
    } else if (Array.isArray(value)) value = value[arrayIndex(token, value.length)];
    else fail(`Invalid token reference '${token}'`);
  }
  return value;
}

// Collect IDs before loading any $ref, even those outside schema keywords.
// Malformed URIs are diagnosed only if the loader actually visits that keyword.
function indexIds(node, parent, pool) {
  if (Array.isArray(node)) {
    for (const item of node) indexIds(item, parent, pool);
    return;
  }
  if (!isObject(node)) return;
  const id = node.get(node.has('id') ? 'id' : '$id');
  const local = typeof id === 'string' && readUrl(id, parent);
  if (local) {
    if (pool.docs.has(local.text)) fail(`Reference already exists: "${local.text}"`);
    pool.docs.set(local.text, node);
  }
  const scope = local || parent;
  pool.scopes.set(node, scope);
  for (const [key, child] of node.entries()) {
    if (key === 'const' || key === 'enum') continue;
    if (['properties', 'dependencies', 'patternProperties'].includes(key)) {
      if (isObject(child)) for (const [, v] of child.entries()) indexIds(v, scope, pool);
    } else indexIds(child, scope, pool);
  }
}

export function schemaPool(root) {
  const pool = { docs: new Map(), scopes: new Map(), refs: new Map() };
  indexIds(root, readUrl(''), pool);
  pool.docs.set('', root);
  return pool;
}

export function reference(node, text, pool) {
  const uri = schemaUrl(text, pool.scopes.get(node));
  let target = pool.docs.get(uri.text);
  if (target === undefined) {
    if (!pool.docs.has(uri.document)) {
      // External resources are outside the inline loader.
      if (uri.scheme && (uri.host || (uri.scheme === 'file' && uri.path.startsWith('/')))) return;
      fail(`Reference ${uri.text} must be canonical`);
    }
    target = pointer(pool.docs.get(uri.document), uri.fragment);
  }
  if (!(isObject(target) || typeof target === 'boolean')) fail('Valid Schema must be of type object');
  pool.refs.set(node, target);
  return target;
}

// After keyword validation, OPA's schemaParser follows references, merges
// allOf, then parses the result (v1/ast/compile.go, Apache-2.0, Copyright The OPA Authors).
const list = (v) => v === undefined ? [] : Array.isArray(v) ? v : [v];
const typesOf = (node) => node.has?.('$ref') ? [] : list(node.get?.('type'));
const typeName = (types) => types.length > 1 ? `[${types.join(',')}]` : types[0] ?? 'Undefined';
const mergeError = (why = '') => {
  throw regoError(CODES.type, 'type checking: unable to merge these schemas' + why);
};

// Keep merged children and inferred types separate from the frozen
// definition. A root only participates in a merge through its explicit types.
function shape(node) {
  if (!isObject(node) || node.has('$ref')) return { node, properties: [], items: [], types: [] };
  const properties = node.get('properties')?.entries().map(([, v]) => v) ?? [];
  return { node, properties, types: [...typesOf(node)], items: [...list(node.get('items'))] };
}

function infer(s) {
  const implied = s.properties.length ? 'object' : s.items.length ? 'array' : null;
  if (implied && !s.types.includes(implied)) s.types.push(implied);
  return s;
}

function merge(left, right) {
  const a = typeName(left.types);
  const b = typeName(right.types);
  if (a !== b) mergeError(`: type mismatch: ${a} and ${b}`);
  if (left.properties.length && right.properties.length) {
    left.properties.push(...right.properties);
  } else if (left.items.length && right.items.length) {
    // Compare the item declarations as loaded, without inferring element types.
    right.items.forEach((item, i) => {
      if (i === left.items.length) left.items.push(item);
      else if (typeName(typesOf(left.items[i])) !== typeName(typesOf(item))) mergeError();
    });
  }
}

function dereference(node, refs) {
  const seen = new Set();
  while (refs.has(node) && !seen.has(node)) {
    seen.add(node);
    node = refs.get(node);
  }
  return node;
}

function allOf(s, refs) {
  const parts = s.node.get('allOf').map((child) => infer(shape(dereference(child, refs))));
  const [result, ...rest] = parts.filter((s) => s.types.length || !s.node.get?.('anyOf')?.length);
  if (!result) return null;
  for (const part of rest) merge(result, part);
  const explicit = s.types;
  if (explicit.length) {
    const shared = ['object', 'array'].some((t) => explicit.includes(t) && result.types.includes(t));
    if (shared) merge(result, infer(s));
    else if (typeName(explicit) !== typeName(result.types)) mergeError();
  }
  return result;
}

export function checkMerges(root, refs) {
  const pending = [];
  const seen = new Set();
  const enqueue = (node) => pending.push(shape(dereference(node, refs)));
  enqueue(root);
  while (pending.length) {
    const s = pending.pop();
    const { node, types } = s;
    if (!isObject(node) || seen.has(node) || node.has('$ref')) continue;
    seen.add(node);
    const any = node.get('anyOf');
    if (any?.length) {
      any.forEach(enqueue);
      if (!types.length) continue;
    }
    if (node.get('allOf')?.length) {
      const result = allOf(s, refs);
      if (result) pending.push(result);
      continue;
    }
    if (!types.length) infer(s);
    if (types.some((t) => ['boolean', 'string', 'integer', 'number'].includes(t))) continue;
    if (types.includes('object')) s.properties.forEach(enqueue);
    else if (types.includes('array')) s.items.forEach(enqueue);
  }
}
