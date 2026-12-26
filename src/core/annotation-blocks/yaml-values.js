// METADATA blocks: a YAML document decoded into OPA's raw annotation, as go.yaml.in/yaml/v3 v3.0.6's decoder fills
// the Go struct field by field: text for scope, title and description (any scalar but a null), a boolean for
// entrypoint (`yes`, `no`, `on`, `off` too), a list of text for organizations (a null item left out), a list of any
// values for authors and related_resources, a list of mappings for schemas, a mapping for compile, custom and labels.
// A value with no Go type asked of it is null, a boolean, text, a number (yaml.js), a list, or a mapping
// {go: 'map', general, entries}: Go's map[string]any when every key is text or a merge key, else its map[any]any
// (`general`), the entries [key, value] under the key's identity as a Go map key. A key written twice in a mapping,
// a merge key of anything but mappings, an alias that holds itself and a value of the wrong kind are refused; a
// field with no Go field is not read at all.
//
// Ported from go.yaml.in/yaml/v3 (decode.go: decoder), Copyright 2011-2016 Canonical Ltd, under the Apache License
// 2.0; the notes of the leaves that read METADATA blocks (docs/leaves) hold the notice.

import { RegoNumber } from '../number.js';
import { YamlFault, utf8Text } from './characters.js';
import { resolve } from './yaml.js';

const YES = new Set(['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON']);
const NO = new Set(['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF']);
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const BASE64 = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

const TEXT_MAP = { map: 'string' };
const FIELDS = new Map([
  ['scope', 'string'], ['title', 'string'], ['entrypoint', 'bool'], ['description', 'string'], ['organizations', { list: 'string' }],
  ['related_resources', { list: 'any' }], ['authors', { list: 'any' }], ['schemas', { list: TEXT_MAP }],
  ['compile', TEXT_MAP], ['custom', TEXT_MAP], ['labels', TEXT_MAP],
]);
const GO_NAMES = new Map([['string', 'string'], ['bool', 'bool'], ['struct', 'ast.rawAnnotation']]);

const MISSING = { ok: false, value: undefined };
const decoded = (value) => ({ ok: true, value });
const isList = (type) => type?.list !== undefined;
const isMap = (type) => type?.map !== undefined;
const goName = (type) => GO_NAMES.get(type) ?? (isList(type) ? `[]${goName(type.list)}` : isMap(type) ? 'map[string]interface {}' : 'interface {}');

// A value of the wrong kind for its Go type: noted, and the document is refused once it is read.
function mismatch(D, node, tag, type) {
  D.faults.push(`cannot unmarshal ${tag} into ${goName(type)}`);
  return MISSING;
}

// The bytes of base64 data (a !!binary scalar) as text; Go's decoder passes over line breaks only.
function binary(text) {
  const data = text.replace(/[\r\n]/g, '');
  if (!BASE64.test(data)) throw new YamlFault('!!binary value contains invalid base64 data');
  const bytes = [];
  for (let i = 0; i < data.length; i += 4) {
    const quad = [...data.slice(i, i + 4)].map((ch) => Math.max(ALPHABET.indexOf(ch), 0));
    const n = ((quad[0] * 64 + quad[1]) * 64 + quad[2]) * 64 + quad[3];
    bytes.push(n >> 16, (n >> 8) & 255, n & 255);
  }
  return utf8Text(bytes.slice(0, bytes.length - (data.match(/=+$/)?.[0].length ?? 0)));
}

// A null where `type` is asked: nothing for a list, a mapping or any value; text, a boolean and the document's
// own struct are left as they were.
const nullInto = (type) => (isList(type) ? decoded([]) : isMap(type) || type === 'any' ? decoded(null) : MISSING);

function scalar(D, node, type) {
  let [tag, value] = node.tag === '!!str' ? ['!!str', node.value] : resolve(node.tag, node.value);
  if (tag === '!!binary') value = binary(value);
  if (value === null) return nullInto(type);
  if (type === 'any') return decoded(value);
  if (type === 'string') return decoded(tag === '!!binary' ? value : node.value);
  if (type !== 'bool') return mismatch(D, node, tag, type);
  if (typeof value === 'boolean') return decoded(value);
  return YES.has(value) || NO.has(value) ? decoded(YES.has(value)) : mismatch(D, node, tag, type);
}

function sequence(D, node, type) {
  if (!isList(type) && type !== 'any') return mismatch(D, node, '!!seq', type);
  const items = [];
  for (const item of node.items) {
    const element = unmarshal(D, item, isList(type) ? type.list : 'any');
    if (element.ok) items.push(element.value);
  }
  return decoded(items);
}

const shortTagOf = (node) => (node.kind === 'alias' ? node.target.tag : node.tag);
const isMergeKey = (node) => node.kind === 'scalar' && node.value === '<<' && node.tag === '!!merge';
const isTextMap = (node) => node.pairs.every(([key]) => ['!!str', '!!merge'].includes(shortTagOf(key)));
const isGoMap = (value) => value?.go === 'map';

// Whether a key stands twice in the mapping `node`: two keys of one kind and one text.
function twice(D, node) {
  const before = D.faults.length;
  node.pairs.forEach(([key], i) => {
    for (const [other] of node.pairs.slice(i + 1)) {
      if (key.kind === other.kind && key.value === other.value) D.faults.push(`mapping key "${other.value}" already defined`);
    }
  });
  return D.faults.length > before;
}

// What tells one key of a Go map from another: its type and its value.
function keyId(key) {
  if (typeof key === 'string') return `s${key}`;
  if (key === null || typeof key === 'boolean') return String(key);
  return key instanceof RegoNumber ? `i${key.text}` : `${key.go}${key.text ?? key.value}`;
}

// A key that a merge may not write again, in the mapping the merge fills.
function claimed(merged, key) {
  if (merged === null) return false;
  if (merged.has(keyId(key))) return true;
  merged.add(keyId(key));
  return false;
}

// The pairs a merge key brings into `out`: a mapping's, or those of each mapping of a list; a key the mapping
// itself has, or an earlier merge brought, stays.
function merge(D, parent, source, type, out) {
  const outer = D.merged;
  if (outer === null) {
    D.merged = new Set();
    for (const [key] of parent.pairs) {
      const own = unmarshal(D, key, 'any');
      if (own.ok && (Array.isArray(own.value) || isGoMap(own.value))) throw new YamlFault('unhashable map key');
      if (own.ok) D.merged.add(keyId(own.value));
    }
  }
  const sources = source.kind === 'seq' ? source.items : [source];
  for (const item of sources) {
    if ((item.kind === 'alias' ? item.target.kind : item.kind) !== 'map') throw new YamlFault('map merge requires map or sequence of maps as the value');
    unmarshal(D, item, type, out);
  }
  D.merged = outer;
}

// The pairs of the mapping `node` put into `out` by `put(key node, value node)`, merge keys last.
function fill(D, node, type, out, put) {
  const merged = D.merged;
  D.merged = null;
  let source = null;
  for (const [key, value] of node.pairs) {
    if (isMergeKey(key)) source = value;
    else put(key, value, merged);
  }
  D.merged = merged;
  if (source !== null) merge(D, node, source, type, out);
  return decoded(out);
}

// The mapping `node` as the document's struct: each key that names a field once, its value as the field's type.
function fields(D, node, raw) {
  const done = new Set();
  return fill(D, node, 'struct', raw, (key, value, merged) => {
    const name = unmarshal(D, key, 'string');
    if (!name.ok || claimed(merged, name.value) || !FIELDS.has(name.value)) return;
    if (done.has(name.value)) D.faults.push(`field ${name.value} already set in type ast.rawAnnotation`);
    else {
      done.add(name.value);
      const field = unmarshal(D, value, FIELDS.get(name.value));
      if (field.ok) raw[name.value] = field.value;
    }
  });
}

function mapping(D, node, type, into) {
  if (twice(D, node)) return MISSING;
  if (type === 'struct') return fields(D, node, into);
  if (!isMap(type) && type !== 'any') return mismatch(D, node, '!!map', type);
  const general = isMap(type) ? type.map === 'any' : !isTextMap(node);
  const out = (isMap(type) ? into : undefined) ?? { go: 'map', general, entries: new Map() };
  return fill(D, node, { map: out.general ? 'any' : 'string' }, out, (key, value, merged) => {
    const name = unmarshal(D, key, out.general ? 'any' : 'string');
    if (!name.ok || claimed(merged, name.value)) return;
    if (Array.isArray(name.value) || isGoMap(name.value)) throw new YamlFault('invalid map key');
    const element = unmarshal(D, value, 'any');
    if (element.ok) out.entries.set(keyId(name.value), [name.value, element.value]);
  });
}

// The share of decoded nodes that may come out of aliases: 99% up to 400,000 nodes, then less and less, 10% from
// 4,000,000 on.
const [FEW, MANY] = [400000, 4000000];
const allowedShare = (nodes) => (nodes <= FEW ? 0.99 : nodes >= MANY ? 0.1 : 0.99 - (0.89 * (nodes - FEW)) / (MANY - FEW));

// One more node decoded: a document that is nearly all aliases is refused, which also ends one that expands without end.
function count(D) {
  D.nodes += 1;
  if (D.aliases.size > 0) D.aliased += 1;
  if (D.aliased > 100 && D.nodes > 1000 && D.aliased / D.nodes > allowedShare(D.nodes)) throw new YamlFault('document contains excessive aliasing');
}

// The node as a value of `type`: {ok, value}; `into` is the mapping or struct a merge fills.
function unmarshal(D, node, type, into) {
  count(D);
  if (node.kind === 'scalar') return scalar(D, node, type);
  if (node.kind === 'seq') return sequence(D, node, type);
  if (node.kind === 'map') return mapping(D, node, type, into);
  if (D.aliases.has(node)) throw new YamlFault(`anchor '${node.value}' value contains itself`);
  D.aliases.add(node);
  const out = unmarshal(D, node.target, type, into);
  D.aliases.delete(node);
  return out;
}

/** rawOf(node): the fields of the document `node` (null: no document) that an annotation has, each as Go reads it. */
export function rawOf(node) {
  const D = { faults: [], aliases: new Set(), merged: null, nodes: 1, aliased: 0 };
  const raw = {};
  if (node !== null) unmarshal(D, node, 'struct', raw);
  if (D.faults.length > 0) throw new YamlFault(D.faults[0]);
  return raw;
}
