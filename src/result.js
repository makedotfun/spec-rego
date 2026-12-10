// L006-result: The result set: rows of expressions and bindings, values as JSON, the canonical text, rows sorted. Its
// row is in DESIGN.md "Leaves".

import { RegoNumber } from './core/number.js';
import { RegoObject, RegoSet, compareStrings } from './core/value.js';

const arrayText = (items) => `[${items.join(',')}]`;
function objectText(pairs) {
  return `{${pairs.sort((a, b) => compareStrings(a[0], b[0]))
    .map(([key, text]) => `${JSON.stringify(key)}:${text}`).join(',')}}`;
}

// resultSet(rows): the canonical JSON text of the result set of `rows`, each {expressions: [{text, value}],
// bindings}.
export function resultSet(rows) {
  const texts = rows.map(({ bindings, expressions }) => {
    const pairs = [['expressions', arrayText(expressions.map(({ text, value }) =>
      objectText([['text', JSON.stringify(text)], ['value', jsonOf(value)]])))]];
    const entries = bindings instanceof Map ? [...bindings] : Object.entries(bindings ?? {});
    if (entries.length) pairs.push(['bindings', objectText(entries.map(([key, value]) => [key, jsonOf(value)]))]);
    return objectText(pairs);
  });
  return arrayText(texts.sort(compareStrings));
}

// jsonOf(value): the canonical JSON text of the Rego value `value`.
export function jsonOf(value) {
  if (value instanceof RegoNumber) return value.text;
  if (value instanceof RegoSet) return arrayText(value.values().map(jsonOf));
  if (Array.isArray(value)) return arrayText(value.map(jsonOf));
  if (value instanceof RegoObject) {
    const pairs = new Map(value.entries().map(([key, v]) => [typeof key === 'string' ? key : jsonOf(key), jsonOf(v)]));
    return objectText([...pairs]);
  }
  return JSON.stringify(value);
}
