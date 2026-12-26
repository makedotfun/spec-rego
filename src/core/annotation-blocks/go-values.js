// METADATA blocks: the Go values a METADATA block decodes to (yaml-values.js) as OPA v1.23.0 turns them into Rego
// values. OPA first makes a map with keys of any type a map of text keys where it walks lists and such maps from a
// field's value (convertYAMLMapKeyTypes; a key that is no text there is a parse error), and stops at a map whose
// keys were text already. Its InterfaceToValue then takes a map of text keys, a list, text, a boolean, null and a
// number as they are (a float written as strconv.FormatFloat(f, 'g', -1, 64), a uint64 read as the int64 it wraps
// to; NaN and the infinities, which OPA keeps as the numbers `NaN`, `+Inf` and `-Inf` with no error and can never
// print, stand as 0, a number all the same); anything else (a timestamp, a map with keys of any type, a schema
// definition as a whole) is written as JSON and read back, as Go's encoding/json writes it: map members sorted,
// floats in the shortest form (`1e-7`, `1e+21`), a timestamp as RFC 3339 text. What JSON cannot write is a
// GoFault, OPA's message.

import { RegoNumber, num } from '../number.js';
import { objectOf } from '../value.js';
import { YamlFault } from './characters.js';
import { goFloat } from './yaml.js';

/** Why Go's JSON could not write a value: OPA's message, after its `ast: interface conversion: `. */
export class GoFault extends Error {}

export const isGoMap = (value) => value?.go === 'map';

/** The [key, value] entries of a Go map. */
export const entriesOf = (map) => [...map.entries.values()];

/** The value under the text key `key` of a Go map, undefined when there is none. */
export const member = (map, key) => map.entries.get(`s${key}`)?.[1];

/** convertKeys(value): OPA's convertYAMLMapKeyTypes of a field's value; a key that is no text is a YamlFault. */
export function convertKeys(value, path = []) {
  if (Array.isArray(value)) return value.map((item, i) => convertKeys(item, [...path, String(i)]));
  if (!isGoMap(value) || !value.general) return value;
  const entries = new Map();
  for (const [key, item] of entriesOf(value)) {
    if (typeof key !== 'string') throw new YamlFault(`invalid map key type(s): ${path.join('/')}`);
    entries.set(`s${key}`, [key, convertKeys(item, [...path, key])]);
  }
  return { go: 'map', general: false, entries };
}

const timeFault = (time) => new GoFault(`json: error calling MarshalJSON for type *time.Time: ${time.fault}`);

// The number of bytes Go's JSON writes for the text `text`, its quotes included.
function stringBytes(text) {
  let bytes = 2;
  for (const ch of text) {
    const point = ch.codePointAt(0);
    if ('"\\\n\r\t\b\f'.includes(ch)) bytes += 2;
    else if (point < 0x20 || '<>&\u2028\u2029'.includes(ch)) bytes += 6;
    else bytes += point < 0x80 ? 1 : point < 0x800 ? 2 : point < 0x10000 ? 3 : 4;
  }
  return bytes;
}

const unsupported = (value) => new GoFault(`json: unsupported value: ${goFloat(value)}`);

// The JSON text of a float, as Go's encoding/json writes it.
function floatText(value) {
  if (!Number.isFinite(value)) throw unsupported(value);
  return Object.is(value, -0) ? '-0' : String(value);
}

// The member name of a map key as Go's JSON writes it, or null for a key it cannot write.
function nameOf(key) {
  if (typeof key === 'string') return key;
  if (key instanceof RegoNumber || key?.go === 'uint') return key.text;
  if (key?.go === 'float' && !Number.isFinite(key.value)) throw unsupported(key.value);
  if (key?.go !== 'time') return null;
  if (key.fault !== null) throw timeFault(key);
  return key.text;
}

const pointer = (path) => (path.length === 0 ? '' : ` within "/${path.map((name) => name.replaceAll('~', '~0').replaceAll('/', '~1')).join('/')}"`);
const byCodePoints = (a, b) => {
  const [x, y] = [Array.from(a, (ch) => ch.codePointAt(0)), Array.from(b, (ch) => ch.codePointAt(0))];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i] - y[i];
  return x.length - y.length;
};

function jsonMap(map, at) {
  at.bytes += 1;
  const members = entriesOf(map).map(([key, value]) => {
    const name = nameOf(key);
    if (name === null) throw new GoFault(`json: unsupported value: jsontext: object member name must be a string${pointer(at.path)} after offset ${at.bytes + 1}`);
    return [name, value];
  });
  members.sort(([a], [b]) => byCodePoints(a, b));
  const pairs = members.map(([name, value], i) => {
    at.bytes += (i > 0 ? 1 : 0) + stringBytes(name) + 1;
    at.path.push(name);
    const pair = [name, jsonOf(value, at)];
    at.path.pop();
    return pair;
  });
  at.bytes += 1;
  return objectOf(pairs);
}

// The value Go's JSON writes for `value` and reads back; `at` counts the bytes written and the path reached.
function jsonOf(value, at) {
  if (value === null || typeof value === 'boolean') {
    at.bytes += String(value).length;
    return value;
  }
  if (typeof value === 'string') {
    at.bytes += stringBytes(value);
    return value;
  }
  if (value instanceof RegoNumber || value.go === 'uint' || value.go === 'float') {
    const text = value.go === 'float' ? floatText(value.value) : value.text;
    at.bytes += text.length;
    return num(text);
  }
  if (value.go === 'time') return jsonOf(nameOf(value), at);
  if (isGoMap(value)) return jsonMap(value, at);
  at.bytes += 1;
  const items = value.map((item, i) => {
    at.bytes += i > 0 ? 1 : 0;
    at.path.push(String(i));
    const out = jsonOf(item, at);
    at.path.pop();
    return out;
  });
  at.bytes += 1;
  return items;
}

/** jsonValue(value): `value` written as Go's JSON and read back as a Rego value; throws a GoFault. */
export const jsonValue = (value) => jsonOf(value, { bytes: 0, path: [] });

/** regoOf(value): OPA's InterfaceToValue of a decoded value; throws a GoFault. */
export function regoOf(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string' || value instanceof RegoNumber) return value;
  if (Array.isArray(value)) return value.map(regoOf);
  if (value.go === 'uint') return num(BigInt.asIntN(64, BigInt(value.text)));
  if (value.go === 'float') return num(Number.isFinite(value.value) ? goFloat(value.value) : '0');
  if (isGoMap(value) && !value.general) return objectOf(entriesOf(value).map(([key, item]) => [key, regoOf(item)]));
  return jsonValue(value);
}
