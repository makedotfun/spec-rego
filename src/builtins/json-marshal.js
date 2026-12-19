// L065-json-marshal: json.marshal: Go's encoding of a value. Its row is in DESIGN.md "Leaves".
// Go's encoding/json over an OPA value: object entries in compare() order, a non-string key written
// as the JSON text of the key, a set as the array of its elements in compare() order, a number as
// its own text, and strings with Go's HTML escaping (<, >, &, U+2028, U+2029 as \uXXXX) and lone
// surrogates replaced by U+FFFD. Iterative, so deep nesting does not overflow the stack.

import { defineBuiltin } from '../core/registry.js';
import { isArray, isObject, isSet, isString } from '../core/value.js';

const ESCAPED = /[<>&\u2028\u2029]/g;
const goString = (text) => JSON.stringify(text.toWellFormed())
  .replace(ESCAPED, (ch) => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);

// marshal(value): the JSON text json.marshal writes for `value`.
export function marshal(root) {
  // Frame: {v, kids, i, parts}; a kid {key} is an object key, quoted once its own text is known.
  const stack = [{ v: root, kids: null, i: 0, parts: [] }];
  let result = '';
  while (stack.length > 0) {
    const f = stack[stack.length - 1];
    if (f.kids === null) {
      const v = f.v;
      if (isArray(v) || isSet(v)) f.kids = isArray(v) ? [...v] : [...v.values()];
      else if (isObject(v)) f.kids = v.entries().flatMap(([k, val]) => [{ key: k }, val]);
      else if (v !== null && typeof v === 'object' && 'key' in v) {
        if (isString(v.key)) { result = goString(v.key); stack.pop(); continue; }
        f.kids = [v.key];
      } else {
        result = isString(v) ? goString(v) : (v?.text ?? String(v));
        stack.pop(); continue;
      }
    }
    if (f.i > 0) f.parts.push(result);
    if (f.i < f.kids.length) {
      stack.push({ v: f.kids[f.i++], kids: null, i: 0, parts: [] });
      continue;
    }
    const v = f.v;
    if (isObject(v)) {
      const pairs = [];
      for (let j = 0; j < f.parts.length; j += 2) pairs.push(`${f.parts[j]}:${f.parts[j + 1]}`);
      result = `{${pairs.join(',')}}`;
    } else if (v !== null && typeof v === 'object' && 'key' in v) result = goString(f.parts[0]);
    else result = `[${f.parts.join(',')}]`;
    stack.pop();
  }
  return result;
}

defineBuiltin('json.marshal', { fn: ([value]) => marshal(value) });
