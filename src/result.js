// L006-result: The result set (DESIGN.md "The result set"). resultSet(rows) is the canonical JSON text of the
// result set of `rows`, each {expressions: [{text, value}], bindings}; jsonOf(value) is the canonical JSON text
// of the Rego value `value`. A row is {"bindings": {...}, "expressions": [{"text", "value"}]} with bindings
// omitted when none are bound; every object's keys are in code-point order; a set is an array in compare()
// order; an object whose key is not a string is keyed by the JSON text of the key; the rows are sorted by their
// canonical text in code-point order; no rows is `[]`.

import { InternalError } from './core/errors.js';
import { RegoNumber } from './core/number.js';
import { compareStrings, isArray, isObject, isSet } from './core/value.js';

/** jsonOf(value): the canonical JSON text of the Rego value `value`. */
export function jsonOf(value) {
  if (value === null) return 'null';
  if (value === true) return 'true';
  if (value === false) return 'false';
  if (value instanceof RegoNumber) return value.text;
  if (typeof value === 'string') return JSON.stringify(value);
  if (isArray(value)) return `[${value.map(jsonOf).join(',')}]`;
  if (isSet(value)) return `[${value.values().map(jsonOf).join(',')}]`;
  if (isObject(value)) {
    const entries = value.entries().map(([k, v]) => [typeof k === 'string' ? k : jsonOf(k), v]);
    entries.sort((a, b) => compareStrings(a[0], b[0]));
    return `{${entries.map(([keyText, v]) => `${JSON.stringify(keyText)}:${jsonOf(v)}`).join(',')}}`;
  }
  throw new InternalError(`not a Rego value: ${String(value)}`);
}

/** The canonical JSON text of one row: its bindings (when any) and its expressions. */
function rowText(row) {
  const parts = [];
  if (row.bindings !== undefined && Object.keys(row.bindings).length > 0) {
    const names = Object.keys(row.bindings).sort(compareStrings);
    parts.push(`"bindings":{${names.map((name) => `${JSON.stringify(name)}:${jsonOf(row.bindings[name])}`).join(',')}}`);
  }
  const expressions = row.expressions.map((e) => `{"text":${JSON.stringify(e.text)},"value":${jsonOf(e.value)}}`).join(',');
  parts.push(`"expressions":[${expressions}]`);
  return `{${parts.join(',')}}`;
}

/** resultSet(rows): the canonical JSON text of the result set of `rows`. */
export function resultSet(rows) {
  const texts = rows.map(rowText);
  texts.sort(compareStrings);
  return `[${texts.join(',')}]`;
}
