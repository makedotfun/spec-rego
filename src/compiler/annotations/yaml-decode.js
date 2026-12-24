// What yaml.Unmarshal does with a parsed document into OPA's `rawAnnotation` struct (decode.go of go.yaml.in/yaml/v3
// v3.0.6; MIT and Apache-2.0, Copyright (c) 2011-2019 Canonical Ltd). Any error yaml.v3 collects is thrown at once:
// the caller only needs to know that there is one. A generic value (Go's `any`) is null, a boolean, a string,
// `{int: BigInt}`, `{float}`, `{time}`, an array, `{strmap: [[key, value]...]}` or `{anymap: [[key, value]...]}`.

import { fail, utf8Decode } from './yaml-reader.js';
import { resolve, TAGS } from './yaml-resolve.js';

const BOOL_TRUE = new Set(['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON']);
const BOOL_FALSE = new Set(['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF']);
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

function decodeBase64(text) {
  const s = text.replace(/[\r\n]/g, '');
  if (s.length % 4 !== 0 || !BASE64.test(s)) fail('!!binary value contains invalid base64 data');
  const bytes = [...s].reduce((acc, c) => (c === '=' ? acc : [...acc, 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'.indexOf(c)]), []);
  const out = [];
  for (let i = 0; i + 1 < bytes.length; i += 4) {
    out.push((bytes[i] << 2) | (bytes[i + 1] >> 4));
    if (bytes[i + 2] !== undefined) out.push(((bytes[i + 1] & 15) << 4) | (bytes[i + 2] >> 2));
    if (bytes[i + 3] !== undefined) out.push(((bytes[i + 2] & 3) << 6) | bytes[i + 3]);
  }
  return utf8Decode(out);
}

/** Follows aliases: the node an alias stands for. A node that holds itself fails. */
export function target(node, seen = new Set()) {
  if (node.kind !== 'alias') return node;
  if (seen.has(node)) fail(`anchor '${node.name}' value contains itself`);
  seen.add(node);
  return target(node.target, seen);
}

const withinSelf = (node, path) => {
  const t = node.kind === 'alias' ? node.target : node;
  if (path.includes(t)) fail('anchor value contains itself');
  return t;
};

// The resolved value of a scalar node: `{tag, out}`, with a binary scalar decoded.
export function resolved(node) {
  if (node.tag === TAGS.str) return { tag: TAGS.str, out: node.value };
  const r = resolve(node.tag, node.value);
  if (r.tag === TAGS.binary) return { tag: r.tag, out: decodeBase64(r.out) };
  return r;
}

const isNull = (node) => node.kind === 'scalar' && resolved(node).out === null;
const type = (node, want) => fail(`cannot unmarshal ${node.tag} into ${want}`);

/** A string field: the text of any scalar; a null leaves `previous`. */
export function decodeString(raw, previous = '') {
  const node = target(raw);
  if (node.kind !== 'scalar') return type(node, 'string');
  const r = resolved(node);
  if (r.out === null) return previous;
  return r.tag === TAGS.binary ? r.out : node.value;
}

/** A bool field. */
export function decodeBool(raw, previous = false) {
  const node = target(raw);
  if (node.kind !== 'scalar') return type(node, 'bool');
  const { out } = resolved(node);
  if (out === null) return previous;
  if (typeof out === 'boolean') return out;
  if (typeof out === 'string' && BOOL_TRUE.has(out)) return true;
  if (typeof out === 'string' && BOOL_FALSE.has(out)) return false;
  return type(node, 'bool');
}

const isMerge = (key) => key.kind === 'scalar' && key.value === '<<' && (key.tag === TAGS.merge || key.tag === '');

// The pairs of a mapping node, [keyNode, valueNode]; two keys of one kind and text are an error.
function pairs(node) {
  const out = [];
  for (let i = 0; i < node.content.length; i += 2) out.push([node.content[i], node.content[i + 1]]);
  const text = (k) => (k.kind === 'alias' ? k.name : k.kind === 'scalar' ? k.value : '');
  for (let i = 0; i < out.length; i += 1) {
    for (let j = i + 1; j < out.length; j += 1) {
      if (out[i][0].kind === out[j][0].kind && text(out[i][0]) === text(out[j][0])) fail('mapping key already defined');
    }
  }
  return out;
}

const mergeSources = (value) => {
  const node = value.kind === 'alias' ? value.target : value;
  if (node.kind === 'map') return [value];
  if (node.kind === 'seq') {
    return node.content.map((item) => {
      const t = item.kind === 'alias' ? item.target : item;
      if (t.kind !== 'map') fail('map merge requires map or sequence of maps as the value');
      return item;
    });
  }
  return fail('map merge requires map or sequence of maps as the value');
};

/**
 * The entries of mapping `raw` for `visit(keyNode, valueNode)`, in order, merges (`<<`) after the explicit keys: a
 * key one `visit` named before (`done`, a Set of what `name(keyNode)` gives) is not visited again.
 */
export function eachEntry(raw, name, visit, done = new Set(), path = []) {
  const node = target(raw);
  if (node.kind !== 'map') return type(node, 'map');
  let merge = null;
  const explicit = pairs(node);
  for (const [k, v] of explicit) {
    if (isMerge(k)) {
      merge = v;
      continue;
    }
    const key = name(k);
    if (key === null) continue;
    if (done.has(key)) continue;
    done.add(key);
    visit(key, v, k);
  }
  if (merge !== null) for (const src of mergeSources(merge)) eachEntry(withinSelf(src, path), name, visit, done, [...path, node]);
  return undefined;
}

/** The name of a key that decodes into a string: its text; null for a null key; a collection fails. */
export function stringKey(key) {
  const node = target(key);
  if (node.kind !== 'scalar') return type(node, 'string');
  return resolved(node).out === null ? null : node.value;
}

/** A value of Go's `any` type. */
export function decodeAny(raw, path = []) {
  const node = target(raw);
  if (path.includes(node)) fail('anchor value contains itself');
  if (node.kind === 'scalar') return resolved(node).out;
  if (node.kind === 'seq') return node.content.map((item) => decodeAny(item, [...path, node]));
  const stringKeys = pairs(node).every(([k]) => k.tag === TAGS.str || k.tag === TAGS.merge);
  const next = [...path, node];
  const decodedKeys = new Map();
  const nameOf = (k) => {
    if (stringKeys) return stringKey(k);
    const v = decodeAny(k, next);
    if (Array.isArray(v) || (v !== null && typeof v === 'object' && ('strmap' in v || 'anymap' in v))) fail('invalid map key');
    const name = typeof v === 'string' ? `s:${v}` : `o:${JSON.stringify(v, (_, x) => (typeof x === 'bigint' ? `${x}n` : x))}`;
    decodedKeys.set(name, v);
    return name;
  };
  const entries = [];
  eachEntry(node, nameOf, (key, v) => entries.push([stringKeys ? key : decodedKeys.get(key), decodeAny(v, next)]), new Set(), path);
  return stringKeys ? { strmap: entries } : { anymap: entries };
}

/** A `map[string]any` field: a null or a mapping; `{strmap}`. */
export function decodeStringMap(raw) {
  const node = target(raw);
  if (node.kind === 'scalar' && resolved(node).out === null) return null;
  const entries = [];
  const seen = new Map();
  eachEntry(node, stringKey, (key, v) => {
    if (seen.has(key)) entries[seen.get(key)] = [key, decodeAny(v)];
    else {
      seen.set(key, entries.length);
      entries.push([key, decodeAny(v)]);
    }
  });
  return { strmap: entries };
}

/** A slice field: null for a null; each element through `decodeItem`. */
export function decodeList(raw, decodeItem, skipNull = false) {
  const node = target(raw);
  if (node.kind === 'scalar' && resolved(node).out === null) return null;
  if (node.kind !== 'seq') return type(node, 'slice');
  // A null cannot be set into a string element: yaml.v3 leaves it out of the slice.
  return node.content.filter((item) => !(skipNull && isNull(target(item)))).map((item) => decodeItem(item));
}

/** Decodes the root node into rawAnnotation: its fields, as read; a missing one is undefined. */
export function decodeRaw(root) {
  const raw = {};
  if (root === null) return raw;
  const node = target(root);
  if (node.kind === 'scalar' && resolved(node).out === null) return raw;
  const fields = {
    scope: (v) => decodeString(v, raw.scope),
    title: (v) => decodeString(v, raw.title),
    description: (v) => decodeString(v, raw.description),
    entrypoint: (v) => decodeBool(v, raw.entrypoint),
    organizations: (v) => decodeList(v, (item) => decodeString(item), true),
    related_resources: (v) => decodeList(v, (item) => decodeAny(item)),
    authors: (v) => decodeList(v, (item) => decodeAny(item)),
    schemas: (v) => decodeList(v, (item) => decodeStringMap(item)),
    compile: decodeStringMap,
    custom: decodeStringMap,
    labels: decodeStringMap,
  };
  const set = new Set();
  eachEntry(node, stringKey, (key, v) => {
    if (!Object.hasOwn(fields, key)) return;
    if (set.has(key)) fail(`field ${key} already set`);
    set.add(key);
    raw[key] = fields[key](v);
  });
  return raw;
}
