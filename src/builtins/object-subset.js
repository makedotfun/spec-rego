// Behavior checked against Open Policy Agent v1.23.0.
// OPA copyright The OPA Authors, Apache-2.0. See NOTICE.md.
// L053. Semantics follow OPA v1.23.0 v1/topdown/subset.go (Apache-2.0, see NOTICE.md).
import { CODES, regoError } from '../core/errors.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isSet } from '../core/value.js';

// Find a contiguous slice. Reuse the prefix after a mismatch instead of
// restarting at every candidate, even for long runs of equal values.
function advance(pattern, prefix, size, value) {
  while (size > 0 && !equal(pattern[size], value)) size = prefix[size - 1];
  return equal(pattern[size], value) ? size + 1 : size;
}

function containsSlice(source, pattern) {
  if (pattern.length === 0) return true;
  if (pattern.length > source.length) return false;
  const prefix = new Uint32Array(pattern.length);
  for (let i = 1; i < pattern.length; i++) {
    prefix[i] = advance(pattern, prefix, prefix[i - 1], pattern[i]);
  }
  let size = 0;
  for (const value of source) {
    size = advance(pattern, prefix, size, value);
    if (size === pattern.length) return true;
  }
  return false;
}

function contained(whole, part) {
  if (isSet(whole) && isSet(part)) {
    for (const item of part) if (!whole.has(item)) return false;
    return true;
  }
  if (isArray(whole) && isArray(part)) return containsSlice(whole, part);
  return equal(whole, part);
}

function covers(source, required) {
  const stack = [[source, required]];
  while (stack.length) {
    const [parent, child] = stack.pop();
    if (parent === child) continue;
    for (const [key, wanted] of child.entries()) {
      const actual = parent.get(key);
      if (actual === undefined) return false;
      if (isObject(actual) && isObject(wanted)) stack.push([actual, wanted]);
      else if (!contained(actual, wanted)) return false;
    }
  }
  return true;
}

// The mixed form in OPA v1.23.0 counts hits, including repeats, and
// checks the remaining count only after visiting an array element.
function coversSet(items, required) {
  let left = required.size;
  for (const item of items) {
    if (required.has(item)) left--;
    if (left === 0) return true;
  }
  return false;
}

function subset([whole, part]) {
  if (isObject(whole) && isObject(part)) return covers(whole, part);
  if (isArray(whole) && isSet(part)) return coversSet(whole, part);
  if ((isArray(whole) && isArray(part)) || (isSet(whole) && isSet(part))) return contained(whole, part);
  throw regoError(CODES.evalType, 'object.subset: both arguments object.subset must be of the same type or array and set');
}

defineBuiltin('object.subset', { fn: subset });
