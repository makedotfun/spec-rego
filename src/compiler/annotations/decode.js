// L095-annotations: decoding a METADATA block's YAML node as OPA does, go-yaml v3 into its rawAnnotation
// struct: scalar resolution (true/false, null, Go-base integers, floats, timestamps), strings taking a
// scalar's raw text, booleans the YAML 1.1 spellings, nulls dropping from string sequences, duplicate keys
// refused in every decoded mapping, unknown fields undecoded. A decoded `any`: null, boolean, string,
// bigint (integer), number (float), {timestamp}, array, Map or {generalMap}.

import { YamlError } from './yaml-util.js';

const RESOLVED_WORDS = new Map([
  ...['true', 'True', 'TRUE'].map((w) => [w, true]),
  ...['false', 'False', 'FALSE'].map((w) => [w, false]),
  ...['', '~', 'null', 'Null', 'NULL'].map((w) => [w, null]),
  ...['.nan', '.NaN', '.NAN'].map((w) => [w, NaN]),
  ...['.inf', '.Inf', '.INF', '+.inf', '+.Inf', '+.INF'].map((w) => [w, Infinity]),
  ...['-.inf', '-.Inf', '-.INF'].map((w) => [w, -Infinity]),
]);

const FLOAT_TEXT = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/;
const INT64_MIN = -(2n ** 63n);
const UINT64_MAX = 2n ** 64n - 1n;

// A YAML integer's bigint in Go ParseInt base-0 form (0x/0o/0b/leading-0 octal), or null.
function parseYamlInt(text) {
  const m = /^([-+]?)(0[xX][0-9a-fA-F]+|0[oO][0-7]+|0[bB][01]+|0[0-7]*|[1-9][0-9]*)$/.exec(text);
  if (m === null) return null;
  let value;
  try {
    value = BigInt(m[2].replace(/^0([0-7]+)$/, '0o$1'));
  } catch {
    return null;
  }
  if (m[1] === '-') value = -value;
  return value >= INT64_MIN && value <= UINT64_MAX ? value : null;
}

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

// A YAML timestamp as Go's RFC3339Nano text, or null: go-yaml's four formats.
function parseYamlTimestamp(text) {
  const m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:([Tt])(\d{1,2}):(\d{1,2}):(\d{1,2})(\.\d+)?(Z|[-+]\d{2}:\d{2})| (\d{1,2}):(\d{1,2}):(\d{1,2})(\.\d+)?)?$/
    .exec(text);
  if (m === null) return null;
  const [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  if (!validDate(year, month, day)) return null;
  const hour = Number(m[5] ?? m[10] ?? 0);
  const minute = Number(m[6] ?? m[11] ?? 0);
  const second = Number(m[7] ?? m[12] ?? 0);
  if (hour > 23 || minute > 59 || second > 59) return null;
  const frac = (m[8] ?? m[13] ?? '').replace(/0+$/, '');
  const zone = m[9] === undefined || m[9] === 'Z' ? 'Z' : m[9];
  if (zone !== 'Z' && (Number(zone.slice(1, 3)) > 23 || Number(zone.slice(4)) > 59)) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${m[1]}-${pad(month)}-${pad(day)}T${pad(hour)}:${pad(minute)}:${pad(second)}${frac === '.' ? '' : frac}${zone}`;
}

function validDate(year, month, day) {
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= DAYS_IN_MONTH[month - 1] + (month === 2 && leap ? 1 : 0);
}

function decodeBinary(text) {
  const compact = text.replace(/\s+/g, '');
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(compact) || compact.length % 4 === 1) {
    throw new YamlError('yaml: !!binary value contains invalid base64 data');
  }
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  let out = '';
  let bits = 0;
  let held = 0;
  for (const c of compact.replace(/=+$/, '')) {
    bits = (bits << 6) | alphabet.indexOf(c);
    held += 6;
    if (held >= 8) {
      held -= 8;
      out += String.fromCharCode((bits >> held) & 0xff);
    }
  }
  return out;
}

// The integer or float a plain scalar's text resolves to, or null.
function resolveNumeric(text, hint, tag) {
  if (!'+-0123456789.'.includes(hint)) return null;
  const plain = text.replace(/_/g, '');
  const int = parseYamlInt(plain);
  if (int !== null) return tag === '!!float' ? { tag, value: Number(int) } : { tag: '!!int', value: int };
  if (FLOAT_TEXT.test(plain)) return { tag: '!!float', value: Number(plain) };
  return null;
}

// The resolved {tag, value} of a scalar node, go-yaml's resolve.
export function resolveScalar(node) {
  const text = node.value;
  const tag = node.tag;
  if (tag === '!!str' || tag === '!') return { tag: '!!str', value: text };
  if (tag === '!!binary') return { tag, value: decodeBinary(text) };
  if (tag !== null && !['!!int', '!!float', '!!bool', '!!null', '!!timestamp'].includes(tag)) {
    return { tag: '!!str', value: text };
  }
  if (node.style !== 'plain' && tag === null) return { tag: '!!str', value: text };
  if (tag === '!!null') {
    if (RESOLVED_WORDS.get(text) === null && RESOLVED_WORDS.has(text)) return { tag, value: null };
    throw new YamlError(`yaml: cannot decode !!str \`${text}\` as a !!null`);
  }
  if (tag === null && RESOLVED_WORDS.has(text)) {
    const value = RESOLVED_WORDS.get(text);
    const wordTag = value === null ? '!!null' : typeof value === 'boolean' ? '!!bool' : '!!float';
    return { tag: wordTag, value };
  }
  if (tag === '!!bool') {
    if (typeof RESOLVED_WORDS.get(text) === 'boolean') return { tag, value: RESOLVED_WORDS.get(text) };
    throw new YamlError(`yaml: cannot decode !!str \`${text}\` as a !!bool`);
  }
  const hint = text[0] ?? '';
  if (tag === '!!timestamp' || (tag === null && hint >= '0' && hint <= '9')) {
    const stamp = parseYamlTimestamp(text);
    if (stamp !== null) return { tag: '!!timestamp', value: { timestamp: stamp } };
    if (tag === '!!timestamp') throw new YamlError(`yaml: cannot decode !!str \`${text}\` as a !!timestamp`);
  }
  const numeric = resolveNumeric(text, hint, tag);
  if (numeric !== null) return numeric;
  if (tag !== null) throw new YamlError(`yaml: cannot decode !!str \`${text}\` as a ${tag}`);
  return { tag: '!!str', value: text };
}

/** The node an alias stands for, through any chain of aliases. */
export function deref(node) {
  let current = node;
  const seen = new Set();
  while (current.kind === 'alias' && !seen.has(current)) {
    seen.add(current);
    current = current.target;
  }
  return current;
}

const isNullNode = (node) => {
  const target = deref(node);
  return target.kind === 'scalar' && resolveScalar(target).tag === '!!null';
};

const isMergeKey = (node) => {
  const target = deref(node);
  return target.kind === 'scalar' && target.style === 'plain' && target.value === '<<' && target.tag === null;
};

function checkDuplicateKeys(pairs) {
  const seen = new Set();
  for (const [key] of pairs) {
    const target = deref(key);
    const id = `${target.kind}:${target.kind === 'scalar' ? target.value : ''}`;
    if (seen.has(id)) throw new YamlError(`yaml: mapping key ${JSON.stringify(target.value ?? '')} already defined`);
    seen.add(id);
  }
}

/** A scalar decoded into a Go string: its raw text, undefined for a null (which drops out, as go-yaml has it). */
export function decodeString(node) {
  const target = deref(node);
  if (target.kind !== 'scalar') throw new YamlError('yaml: cannot unmarshal into string');
  const resolved = resolveScalar(target);
  if (resolved.tag === '!!null') return undefined;
  return resolved.tag === '!!binary' ? resolved.value : target.value;
}

const BOOL_WORDS = new Map([
  ['y', true], ['Y', true], ['yes', true], ['Yes', true], ['YES', true], ['on', true], ['On', true], ['ON', true],
  ['n', false], ['N', false], ['no', false], ['No', false], ['NO', false], ['off', false], ['Off', false], ['OFF', false],
]);

function decodeBool(node) {
  const target = deref(node);
  if (target.kind !== 'scalar') throw new YamlError('yaml: cannot unmarshal into bool');
  const resolved = resolveScalar(target);
  if (resolved.tag === '!!null') return undefined;
  if (typeof resolved.value === 'boolean') return resolved.value;
  if (typeof resolved.value === 'string' && BOOL_WORDS.has(resolved.value)) return BOOL_WORDS.get(resolved.value);
  throw new YamlError(`yaml: cannot unmarshal ${resolved.tag} into bool`);
}

function decodeSeq(node, decodeItem) {
  const target = deref(node);
  if (isNullNode(target)) return null;
  if (target.kind !== 'seq') throw new YamlError('yaml: cannot unmarshal into slice');
  const out = [];
  for (const item of target.items) {
    const value = decodeItem(item);
    if (value !== undefined) out.push(value);
  }
  return out;
}

function spreadPairs(node) {
  const target = deref(node);
  checkDuplicateKeys(target.pairs);
  const explicit = target.pairs.filter(([key]) => !isMergeKey(key));
  const merged = [];
  for (const [key, value] of target.pairs) {
    if (!isMergeKey(key)) continue;
    const source = deref(value);
    const sources = source.kind === 'seq' ? source.items : [source];
    for (const each of sources) {
      const map = deref(each);
      if (map.kind !== 'map') throw new YamlError('yaml: map merge requires map or sequence of maps as the value');
      merged.push(...spreadPairs(map));
    }
  }
  const seen = new Set();
  return [...explicit, ...merged].filter(([key]) => {
    const name = key.kind === 'scalar' || key.kind === 'alias' ? decodeString(key) : null;
    if (name === null || name === undefined) return true;
    if (seen.has(name)) return false;
    seen.add(name);
    return true;
  });
}

/** A mapping decoded into map[string]any: a Map of decoded values, or null for a YAML null. */
export function decodeStringMap(node) {
  const target = deref(node);
  if (isNullNode(target)) return null;
  if (target.kind !== 'map') throw new YamlError('yaml: cannot unmarshal into map[string]interface {}');
  const out = new Map();
  for (const [key, value] of spreadPairs(target)) {
    const name = decodeString(key);
    if (name !== undefined) out.set(name, decodeAny(value));
  }
  return out;
}

/** A node decoded into an `any`, as go-yaml leaves it (see the file head for the shapes). */
export function decodeAny(node) {
  const target = deref(node);
  if (target.kind === 'scalar') return resolveScalar(target).value;
  if (target.kind === 'seq') return target.items.map((item) => decodeAny(item));
  const stringKeyed = target.pairs.every(([key]) => {
    const k = deref(key);
    return isMergeKey(k) || (k.kind === 'scalar' && resolveScalar(k).tag === '!!str');
  });
  if (stringKeyed) return decodeStringMap(target);
  checkDuplicateKeys(target.pairs);
  return {
    generalMap: target.pairs
      .filter(([key]) => !isMergeKey(key))
      .map(([key, value]) => [decodeAny(key), decodeAny(value)]),
  };
}

/**
 * convertMapKeys(value): OPA's convertYAMLMapKeyTypes over a decoded `any`: every mapping's keys must be
 * strings, the error naming the path of the first that is not.
 */
export function convertMapKeys(value, path = []) {
  if (value instanceof Map) {
    const out = new Map();
    for (const [key, each] of value) out.set(key, convertMapKeys(each, [...path, key]));
    return out;
  }
  if (Array.isArray(value)) return value.map((each, i) => convertMapKeys(each, [...path, String(i)]));
  if (value !== null && typeof value === 'object' && 'generalMap' in value) {
    throw new YamlError(`invalid map key type(s): ${path.join('/')}`);
  }
  return value;
}

const STRING_FIELDS = ['scope', 'title', 'description'];

/**
 * decodeAnnotation(node): the rawAnnotation fields of a METADATA block's YAML: scope, title, description,
 * entrypoint, organizations, relatedResources and authors (decoded `any` lists), schemas (a list of
 * string-keyed Maps or nulls), and compile, custom and labels (string-keyed Maps or null).
 */
export function decodeAnnotation(node) {
  const raw = {
    scope: '', title: '', description: '', entrypoint: false,
    organizations: null, relatedResources: null, authors: null, schemas: null,
    compile: null, custom: null, labels: null,
  };
  const target = deref(node);
  if (isNullNode(target)) return raw;
  if (target.kind !== 'map') throw new YamlError('yaml: cannot unmarshal into ast.rawAnnotation');
  for (const [key, value] of spreadPairs(target)) {
    const name = decodeString(key);
    if (name === undefined) continue;
    if (STRING_FIELDS.includes(name)) raw[name] = decodeString(value) ?? '';
    else if (name === 'entrypoint') raw.entrypoint = decodeBool(value) ?? false;
    else if (name === 'organizations') raw.organizations = decodeSeq(value, decodeString);
    else if (name === 'related_resources') raw.relatedResources = decodeSeq(value, decodeAny);
    else if (name === 'authors') raw.authors = decodeSeq(value, decodeAny);
    else if (name === 'schemas') {
      raw.schemas = decodeSeq(value, (item) => (isNullNode(item) ? null : decodeStringMap(item)));
    } else if (name === 'compile' || name === 'custom' || name === 'labels') {
      raw[name] = decodeStringMap(value);
    }
  }
  return raw;
}
