// L095-annotations: the values of a METADATA block's YAML, read the way OPA's rawAnnotation struct is decoded by
// go.yaml.in/yaml/v3 (a string field takes any scalar's text, a bool field takes YAML 1.1's yes/no words too, a
// slice or map field takes null as none), and the `any` values of custom, labels, authors and related_resources
// turned into Rego values as ast.InterfaceToValue writes them (a float in Go's shortest %g form).

import { num } from '../../core/number.js';
import { arrayOf, objectOf } from '../../core/value.js';

export class AnnotationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AnnotationError';
  }
}

/** Throws the AnnotationError `message`. */
export function fail(message) {
  throw new AnnotationError(message);
}

const INT = /^[-+]?(0[xX][0-9a-fA-F]+|0[bB][01]+|0[oO][0-7]+|0[0-7]*|[1-9][0-9]*)$/;
const FLOAT = /^[-+]?(\.[0-9]+|[0-9]+(\.[0-9]*)?)([eE][-+]?[0-9]+)?$/;
const INT64 = 2n ** 63n;
const UINT64 = 2n ** 64n;
const YES = new Set(['y', 'Y', 'yes', 'Yes', 'YES', 'on', 'On', 'ON']);
const NO = new Set(['n', 'N', 'no', 'No', 'NO', 'off', 'Off', 'OFF']);

// strconv.ParseInt(plain, 0, 64), then ParseUint: the integer, or undefined when neither reads it.
function intOf(plain) {
  const m = INT.exec(plain);
  if (m === null) return undefined;
  const digits = m[1];
  let v;
  if (/^0[xXbBoO]/.test(digits)) v = BigInt(`0${digits[1].toLowerCase()}${digits.slice(2)}`);
  else if (digits.length > 1 && digits[0] === '0') v = BigInt(`0o${digits.slice(1)}`);
  else v = BigInt(digits);
  if (plain[0] === '-') v = -v;
  if (v >= -INT64 && v < INT64) return v;
  return v >= 0n && v < UINT64 ? v : undefined;
}

/** yaml.v3's value of the scalar `node` decoded into `any`: null, a boolean, a bigint, a float (number) or a string. */
export function resolveScalar(node) {
  if (!node.plain) return node.text;
  const t = node.text;
  if (t === '' || t === '~' || t === 'null' || t === 'Null' || t === 'NULL') return null;
  if (t === 'true' || t === 'True' || t === 'TRUE') return true;
  if (t === 'false' || t === 'False' || t === 'FALSE') return false;
  if (!/^[-+.0-9]/.test(t)) return t;
  if (/^[-+]?\.(inf|Inf|INF)$/.test(t) || /^\.(nan|NaN|NAN)$/.test(t)) fail(`unsupported float value ${t}`);
  const plain = t.replace(/_/g, '');
  const i = intOf(plain);
  if (i !== undefined) return i;
  if (FLOAT.test(plain)) {
    const f = Number(plain);
    if (Number.isFinite(f)) return f;
  }
  return t;
}

/** The `any` value of `node`: a sequence as an array, a mapping as a Map of resolved keys. */
export function resolve(node) {
  if (node.kind === 'scalar') return resolveScalar(node);
  if (node.kind === 'seq') return node.items.map(resolve);
  return new Map(node.entries.map(([k, v]) => [resolve(k), resolve(v)]));
}

const tagOf = (node) => (node.kind === 'scalar' ? `!!${typeof resolveScalar(node) === 'string' ? 'str' : 'scalar'} \`${node.text}\`` : `!!${node.kind}`);

/** A string field's value: a scalar's text (null is ''). */
export function asString(node) {
  if (node.kind !== 'scalar') fail(`cannot unmarshal ${tagOf(node)} into string`);
  return resolveScalar(node) === null ? '' : node.text;
}

/** A bool field's value. */
export function asBool(node) {
  if (node.kind !== 'scalar') fail(`cannot unmarshal ${tagOf(node)} into bool`);
  const v = resolveScalar(node);
  if (v === null) return false;
  if (typeof v === 'boolean') return v;
  if (typeof v === 'string' && YES.has(v)) return true;
  if (typeof v === 'string' && NO.has(v)) return false;
  return fail(`cannot unmarshal ${tagOf(node)} into bool`);
}

const isNull = (node) => node.kind === 'scalar' && resolveScalar(node) === null;

/** A slice field's value: null, or the items each read by `item(node)`. */
export function asSeq(node, item, type) {
  if (isNull(node)) return null;
  if (node.kind !== 'seq') fail(`cannot unmarshal ${tagOf(node)} into ${type}`);
  return node.items.map(item);
}

/** A map[string]T field's value: null, or a Map from each key's text to `value(node)`. */
export function asStringMap(node, value, type) {
  if (isNull(node)) return null;
  if (node.kind !== 'map') fail(`cannot unmarshal ${tagOf(node)} into ${type}`);
  return new Map(node.entries.map(([k, v]) => [asString(k), value(v)]));
}

/** strconv.FormatFloat(f, 'g', -1, 64): the shortest digits, in %e form below 1e-4 and from 1e6 up. */
export function goFloatText(f) {
  if (f === 0) return Object.is(f, -0) ? '-0' : '0';
  const [mant, e] = f.toExponential().split('e');
  const exp = Number(e);
  if (exp < -4 || exp >= 6) return `${mant}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  return String(f);
}

/**
 * convertYAMLMapKeyTypes: `v` with every mapping's keys checked to be strings, by `path` (the keys and indices down
 * to it) in the error "invalid map key type(s): a/0/b".
 */
export function checkKeys(v, path = []) {
  if (v instanceof Map) {
    for (const [k, val] of v) {
      if (typeof k !== 'string') fail(`invalid map key type(s): ${path.join('/')}`);
      checkKeys(val, [...path, k]);
    }
  } else if (Array.isArray(v)) {
    v.forEach((item, i) => checkKeys(item, [...path, String(i)]));
  }
  return v;
}

/** The Rego value of the checked `any` value `v` (ast.InterfaceToValue). */
export function toRego(v) {
  if (v === null || typeof v === 'boolean' || typeof v === 'string') return v;
  if (typeof v === 'bigint') return num(v);
  if (typeof v === 'number') return num(goFloatText(v));
  if (Array.isArray(v)) return arrayOf(v.map(toRego));
  return objectOf([...v].map(([k, val]) => [k, toRego(val)]));
}

/** Go's %s of the `any` value `v`, as OPA's messages quote a faulty author or related resource. */
export function show(v) {
  if (typeof v === 'string') return v;
  if (v === null) return '%!s(<nil>)';
  if (typeof v === 'boolean') return `%!s(bool=${v})`;
  if (typeof v === 'bigint') return `%!s(int=${v})`;
  if (typeof v === 'number') return `%!s(float64=${goFloatText(v)})`;
  if (Array.isArray(v)) return `[${v.map(show).join(' ')}]`;
  const entries = [...v].map(([k, val]) => [show(k), show(val)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `map[${entries.map(([k, val]) => `${k}:${val}`).join(' ')}]`;
}

/** getSafeString: the string under `key` in the Map `m`, or '' when there is none or it is not a string. */
export function safeString(m, key) {
  const v = m.get(key);
  return typeof v === 'string' ? v : '';
}
