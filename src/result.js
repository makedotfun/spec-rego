// The result set (L006-result): rows of expressions and bindings, values
// as JSON, the canonical text, rows sorted. A value is OPA's JSON of it: a
// set is an array in compare() order; an object's non-string key is the JSON
// text of the key. The canonical text has no spaces, every object's keys in
// code point order, numbers as their exact text, and rows sorted by their
// canonical texts in code point order. `bindings` is left out when empty.

import { InternalError } from './core/errors.js';
import { compareStrings, isNumber, isObject, isSet } from './core/value.js';

/** jsonOf(value): the canonical JSON text of the Rego value `value`. */
export function jsonOf(value) {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (typeof value === 'string') return JSON.stringify(value);
  if (isNumber(value)) return value.text;
  if (Array.isArray(value)) return `[${value.map(jsonOf).join(',')}]`;
  if (isSet(value)) return `[${value.values().map(jsonOf).join(',')}]`;
  if (isObject(value)) {
    const entries = value.entries().map(([k, v]) => [typeof k === 'string' ? k : jsonOf(k), jsonOf(v)]);
    entries.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${v}`).join(',')}}`;
  }
  throw new InternalError(`not a Rego value: ${String(value)}`);
}

/** The canonical JSON text of one row: its bindings (when any) and its expressions. */
function rowText(row) {
  const expressions = row.expressions.map((e) => `{"text":${JSON.stringify(e.text)},"value":${jsonOf(e.value)}}`);
  const parts = [];
  if (row.bindings !== undefined && Object.keys(row.bindings).length > 0) {
    const names = Object.keys(row.bindings).sort(compareStrings);
    const bindings = names.map((n) => `${JSON.stringify(n)}:${jsonOf(row.bindings[n])}`).join(',');
    parts.push(`"bindings":{${bindings}}`);
  }
  parts.push(`"expressions":[${expressions.join(',')}]`);
  return `{${parts.join(',')}}`;
}

/** resultSet(rows): the canonical JSON text of the result set of `rows`, each {expressions: [{text, value}], bindings}. */
export function resultSet(rows) {
  const texts = rows.map((row) => rowText(row));
  texts.sort(compareStrings);
  return `[${texts.join(',')}]`;
}
