// L095-annotations: yaml.Unmarshal of a METADATA block's root node into OPA's rawAnnotation, as yaml.v3 decodes it:
// each known key into its field's Go type (string, bool, []string, []any, []map[string]any, map[string]any), unknown
// keys skipped, a key given twice refused, and a value of the wrong kind refused. A decoded `any` keeps Go's shape:
// a mapping whose keys are all strings is {map: 'string', entries}, any other mapping {map: 'any', entries}, a
// sequence an array, a scalar its resolved value (yaml-resolve.js).

import { YamlError } from './yaml-reader.js';
import { coreTag, resolveTag, scalarValue } from './yaml-resolve.js';

const fail = (message) => {
  throw new YamlError(`unmarshal errors:\n  ${message}`);
};

const kindName = (node) => (node.kind === 'scalar' ? `!!${resolveTag(node)}` : `!!${node.kind}`);
const isNull = (node) => node.kind === 'scalar' && resolveTag(node) === 'null';
const isMergeKey = (key) => key.kind === 'scalar' && key.style === 'plain' && key.value === '<<' && key.tag === null;

/** yaml.v3's unique keys: two keys of one mapping of the same kind and text are refused. */
function checkDuplicates(node) {
  const seen = new Set();
  for (const { key } of node.pairs) {
    const id = `${key.kind}:${key.kind === 'scalar' ? key.value : ''}`;
    if (seen.has(id)) fail(`line ${key.line}: mapping key "${key.value ?? ''}" already defined`);
    seen.add(id);
  }
}

/** The pairs of a mapping with its `<<` merge keys spread in (a mapping or a sequence of mappings). */
function mergedPairs(node) {
  const pairs = [];
  for (const pair of node.pairs) {
    if (!isMergeKey(pair.key)) {
      pairs.push(pair);
      continue;
    }
    const sources = pair.value.kind === 'seq' ? pair.value.items : [pair.value];
    for (const source of sources) {
      if (source.kind !== 'map') fail(`line ${source.line}: map merge requires map or sequence of maps as the value`);
      for (const inner of mergedPairs(source)) {
        if (!pairs.some((p) => sameKey(p.key, inner.key))) pairs.push(inner);
      }
    }
  }
  return pairs;
}

const sameKey = (a, b) => a.kind === 'scalar' && b.kind === 'scalar' && a.value === b.value;

/** A node decoded into Go's `any`. */
export function decodeAny(node) {
  if (node.kind === 'scalar') return scalarValue(node);
  if (node.kind === 'seq') return node.items.map(decodeAny);
  checkDuplicates(node);
  const pairs = mergedPairs(node);
  const strings = pairs.every(({ key }) => key.kind === 'scalar' && resolveTag(key) === 'str');
  if (strings) return { map: 'string', entries: pairs.map(({ key, value }) => [key.value, decodeAny(value)]) };
  return { map: 'any', entries: pairs.map(({ key, value }) => [decodeAny(key), decodeAny(value)]) };
}

/** A node decoded into a Go string: any scalar (a null is ""), never a collection. */
function decodeString(node) {
  if (node.kind !== 'scalar') fail(`line ${node.line}: cannot unmarshal !!${node.kind} into string`);
  const tag = resolveTag(node);
  return tag === 'null' ? '' : node.value;
}

const YAML11_BOOLS = new Map([
  ...['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON'].map((s) => [s, true]),
  ...['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF'].map((s) => [s, false]),
]);

/** A node decoded into a Go bool: a bool, a null (false), or one of YAML 1.1's words for one. */
function decodeBool(node) {
  if (node.kind !== 'scalar') fail(`line ${node.line}: cannot unmarshal !!${node.kind} into bool`);
  const tag = resolveTag(node);
  if (tag === 'null') return false;
  if (tag === 'bool') return scalarValue(node, tag);
  if (tag === 'str' && YAML11_BOOLS.has(node.value)) return YAML11_BOOLS.get(node.value);
  return fail(`line ${node.line}: cannot unmarshal ${kindName(node)} \`${node.value}\` into bool`);
}

/** A node decoded into a Go slice: a null is none, a sequence each item decoded, anything else refused. */
function decodeSlice(node, item, type) {
  if (isNull(node)) return [];
  if (node.kind !== 'seq') fail(`line ${node.line}: cannot unmarshal ${kindName(node)} into ${type}`);
  return node.items.map(item);
}

/** A node decoded into Go's map[string]any: a null is nil, a mapping's scalar keys as strings. */
function decodeStringMap(node) {
  if (isNull(node)) return null;
  if (node.kind !== 'map') fail(`line ${node.line}: cannot unmarshal ${kindName(node)} into map[string]interface {}`);
  checkDuplicates(node);
  return mergedPairs(node).map(({ key, value }) => [decodeString(key), decodeAny(value)]);
}

const FIELDS = new Map([
  ['scope', ['scope', decodeString]],
  ['title', ['title', decodeString]],
  ['description', ['description', decodeString]],
  ['entrypoint', ['entrypoint', decodeBool]],
  ['organizations', ['organizations', (n) => decodeSlice(n, decodeString, '[]string')]],
  ['related_resources', ['relatedResources', (n) => decodeSlice(n, decodeAny, '[]interface {}')]],
  ['authors', ['authors', (n) => decodeSlice(n, decodeAny, '[]interface {}')]],
  ['schemas', ['schemas', (n) => decodeSlice(n, decodeStringMap, '[]map[string]interface {}')]],
  ['compile', ['compile', decodeStringMap]],
  ['custom', ['custom', decodeStringMap]],
  ['labels', ['labels', decodeStringMap]],
]);

/** The rawAnnotation of a block's root node (null: an empty document). */
export function decodeAnnotation(root) {
  const raw = {
    scope: '', title: '', description: '', entrypoint: false, organizations: [], relatedResources: [], authors: [],
    schemas: [], compile: null, custom: null, labels: null,
  };
  if (root === null || isNull(root)) return raw;
  if (root.kind !== 'map') {
    const shown = root.kind === 'scalar' ? ` \`${root.value}\`` : '';
    fail(`line ${root.line}: cannot unmarshal ${kindName(root)}${shown} into ast.rawAnnotation`);
  }
  if (coreTag(root) !== null && coreTag(root) !== 'map') fail(`line ${root.line}: cannot unmarshal into ast.rawAnnotation`);
  checkDuplicates(root);
  for (const { key, value } of mergedPairs(root)) {
    const field = FIELDS.get(decodeString(key));
    if (field !== undefined) raw[field[0]] = field[1](value);
  }
  return raw;
}
