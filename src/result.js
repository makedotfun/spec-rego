// L006-result: The result set: rows of expressions and bindings, values as JSON, the canonical text, rows sorted. Its
// row is in DESIGN.md "Leaves".
//
// The canonical text: no spaces; object keys sorted by code point at every level (Go's string order, not UTF-16
// code units); arrays in order; strings as JSON.stringify writes them; a RegoNumber as its exact text; a RegoObject
// with non-string keys as the JSON text of the key, last in compare order winning on duplicate keys; a RegoSet as
// an array in compare order. A row is `{"bindings": ..., "expressions": [{"text": ..., "value": ...}]}` (`bindings`
// only where there is one), and the rows are sorted by their canonical texts in code point order.

import { InternalError } from './core/errors.js';
import { isArray, isNumber, isObject, isSet } from './core/value.js';

/** -1, 0 or 1: `a` against `b` by code point (a lone surrogate counts as its own code unit). */
export function compareCodePoints(a, b) {
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const x = a.codePointAt(i);
    const y = b.codePointAt(j);
    if (x !== y) return x < y ? -1 : 1;
    i += x > 0xffff ? 2 : 1;
    j += y > 0xffff ? 2 : 1;
  }
  if (i < a.length) return 1;
  return j < b.length ? -1 : 0;
}

/** The canonical JSON text of a RegoObject: keys deduplicated by their JSON text, sorted by code point. */
function objectText(obj) {
  const byKey = new Map();
  for (const [k, v] of obj.entries()) {
    const jk = typeof k === 'string' ? k : canonical(k);
    byKey.set(jk, v);
  }
  const keys = [...byKey.keys()].sort(compareCodePoints);
  const parts = keys.map((jk) => `${JSON.stringify(jk)}:${canonical(byKey.get(jk))}`);
  return `{${parts.join(',')}}`;
}

/** The canonical JSON text of a value: a Rego value, or a plain object or array (a row, an expression, bindings). */
function canonical(value) {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (isNumber(value)) return value.text;
  if (isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (isObject(value)) return objectText(value);
  if (isSet(value)) return `[${value.values().map(canonical).join(',')}]`;
  if (typeof value === 'object') {
    const keys = Object.keys(value).sort(compareCodePoints);
    const parts = keys.map((k) => `${JSON.stringify(k)}:${canonical(value[k])}`);
    return `{${parts.join(',')}}`;
  }
  throw new InternalError(`not a Rego value: ${String(value)}`);
}

// jsonOf(value): the canonical JSON text of the Rego value `value`.
export function jsonOf(value) {
  return canonical(value);
}

// resultSet(rows): the canonical JSON text of the result set of `rows`, each {expressions: [{text, value}],
// bindings}.
export function resultSet(rows) {
  const texts = rows.map((row) => canonical(row));
  texts.sort(compareCodePoints);
  return `[${texts.join(',')}]`;
}
