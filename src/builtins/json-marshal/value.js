// L065-json-marshal: ast.JSON + encoding/json Marshal as OPA's builtinJSONMarshal runs them
// (v1/topdown/encoding.go, v1/ast/term.go valueToInterface), copyright The OPA Authors, Apache
// License 2.0 (NOTICE.md). A Rego value becomes JSON: null, boolean, number text exactly, string,
// an array as itself, a set as its elements in compare() order, and an object as a map whose
// non-string keys are first written as their own compact JSON text (JSON-encoded with the same
// escaping) and whose entries collide by that text in object compare() order, the later value
// standing. The JSON object then writes its keys in code point order of their UTF-8 bytes, the
// same order Go's map keys sort in.

import { isArray, isBoolean, isNumber, isObject, isSet, isString } from '../../core/value.js';
import { jsonString } from './string.js';

class JsonNumber {
  constructor(text) {
    this.text = text;
  }
}

/** Go's string order: UTF-8 byte order, which is code point order. */
function compareCodePoints(a, b) {
  const aa = a[Symbol.iterator]();
  const bb = b[Symbol.iterator]();
  for (;;) {
    const x = aa.next();
    const y = bb.next();
    if (x.done || y.done) {
      if (x.done && y.done) return 0;
      return x.done ? -1 : 1;
    }
    const cx = x.value.codePointAt(0);
    const cy = y.value.codePointAt(0);
    if (cx !== cy) return cx - cy;
  }
}

function toJson(value) {
  if (value === null || isBoolean(value) || isString(value)) return value;
  if (isNumber(value)) return new JsonNumber(value.text);
  if (isArray(value)) return value.map(toJson);
  if (isSet(value)) return value.values().map(toJson);
  if (isObject(value)) {
    const map = new Map();
    for (const [key, item] of value.entries()) {
      const name = isString(key) ? key : encodeValue(toJson(key));
      map.set(name, toJson(item));
    }
    return map;
  }
  return null;
}

function encodeValue(node) {
  if (node === null) return 'null';
  if (node === true) return 'true';
  if (node === false) return 'false';
  if (isString(node)) return jsonString(node);
  if (node instanceof JsonNumber) return node.text;
  if (Array.isArray(node)) return `[${node.map(encodeValue).join(',')}]`;
  const keys = [...node.keys()].sort(compareCodePoints);
  const parts = keys.map((key) => `${jsonString(key)}:${encodeValue(node.get(key))}`);
  return `{${parts.join(',')}}`;
}

/** marshal(value): the JSON text json.marshal writes for `value`. */
export function marshal(value) {
  return encodeValue(toJson(value));
}
