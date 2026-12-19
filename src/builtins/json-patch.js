// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape.
// OPA's JSON Patch implementation (topdown/json.go): applies RFC 6902 operations (add, remove,
// replace, move, copy, test) to Rego values including sets and array-form paths.

import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, equal, isArray, isNumber, isObject, isSet, isString, objectOf, setOf } from '../core/value.js';

const NAME = 'json.patch';
const INDEX_RE = /^(?:0|[1-9][0-9]*)$/;

function parsePath(raw) {
  if (isArray(raw)) return raw;
  if (!isString(raw)) throw builtinError(NAME, 'path must be string or array');
  if (raw === '') return [];
  const trimmed = raw.startsWith('/') ? raw.slice(1) : raw;
  return trimmed.split('/').map((p) => p.split('~1').join('/').split('~0').join('~'));
}

function arrayIndex(seg, len, allowDash) {
  if (allowDash && seg === '-') return len;
  if (isNumber(seg) && isInteger(seg)) {
    const n = toBigInt(seg);
    if (n >= 0n && n <= BigInt(len)) return Number(n);
  }
  if (isString(seg) && INDEX_RE.test(seg)) {
    const n = Number(seg);
    if (n <= len) return n;
  }
  throw builtinError(NAME, 'invalid array index');
}

function getAt(doc, path) {
  let cur = doc;
  for (const seg of path) {
    if (isObject(cur)) {
      if (!cur.has(seg)) throw builtinError(NAME, 'path not found');
      cur = cur.get(seg);
    } else if (isArray(cur)) {
      const idx = arrayIndex(seg, cur.length, false);
      if (idx >= cur.length) throw builtinError(NAME, 'array index out of bounds');
      cur = cur[idx];
    } else if (isSet(cur)) {
      if (!cur.has(seg)) throw builtinError(NAME, 'set element not found');
      cur = seg;
    } else {
      throw builtinError(NAME, 'cannot traverse non-collection');
    }
  }
  return cur;
}

function updateObject(obj, key, op, val, rest) {
  if (rest.length > 0) {
    if (!obj.has(key)) throw builtinError(NAME, 'path not found');
    const next = applyAt(obj.get(key), rest, op, val);
    const pairs = [...obj.entries()].map(([k, v]) => (equal(k, key) ? [k, next] : [k, v]));
    return objectOf(pairs);
  }
  if (op === 'add') {
    const pairs = [...obj.entries()].filter(([k]) => !equal(k, key));
    pairs.push([key, val]);
    return objectOf(pairs);
  }
  if (!obj.has(key)) throw builtinError(NAME, 'path not found');
  if (op === 'remove') return objectOf([...obj.entries()].filter(([k]) => !equal(k, key)));
  const pairs = [...obj.entries()].map(([k, v]) => (equal(k, key) ? [k, val] : [k, v]));
  return objectOf(pairs);
}

function updateArray(arr, seg, op, val, rest) {
  if (rest.length > 0) {
    const idx = arrayIndex(seg, arr.length, false);
    if (idx >= arr.length) throw builtinError(NAME, 'array index out of bounds');
    const copy = [...arr];
    copy[idx] = applyAt(arr[idx], rest, op, val);
    return arrayOf(copy);
  }
  if (op === 'add') {
    const idx = arrayIndex(seg, arr.length, true);
    const copy = [...arr];
    copy.splice(idx, 0, val);
    return arrayOf(copy);
  }
  const idx = arrayIndex(seg, arr.length, false);
  if (idx >= arr.length) throw builtinError(NAME, 'array index out of bounds');
  const copy = [...arr];
  if (op === 'remove') copy.splice(idx, 1);
  else copy[idx] = val;
  return arrayOf(copy);
}

function updateSet(set, key, op, val, rest) {
  if (rest.length > 0) {
    if (!set.has(key)) throw builtinError(NAME, 'set element not found');
    const next = applyAt(key, rest, op, val);
    const items = [...set.values()].filter((e) => !equal(e, key));
    items.push(next);
    return setOf(items);
  }
  if (op === 'add') {
    if (!equal(key, val)) throw builtinError(NAME, 'set add key must equal value');
    return setOf([...set.values(), val]);
  }
  if (!set.has(key)) throw builtinError(NAME, 'set element not found');
  const items = [...set.values()].filter((e) => !equal(e, key));
  if (op === 'replace') items.push(val);
  return setOf(items);
}

function applyAt(doc, path, op, val) {
  if (path.length === 0) {
    if (op === 'remove') throw builtinError(NAME, 'cannot remove root');
    return val;
  }
  const [head, ...rest] = path;
  if (isObject(doc)) return updateObject(doc, head, op, val, rest);
  if (isArray(doc)) return updateArray(doc, head, op, val, rest);
  if (isSet(doc)) return updateSet(doc, head, op, val, rest);
  throw builtinError(NAME, 'cannot patch non-collection');
}

function isProperPrefix(a, b) {
  if (a.length >= b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (!equal(a[i], b[i])) return false;
  }
  return true;
}

function requireField(patch, key) {
  if (!patch.has(key)) throw builtinError(NAME, `missing required field: ${key}`);
  return patch.get(key);
}

function applyOne(doc, patch) {
  if (!isObject(patch)) throw builtinError(NAME, 'patch operation must be an object');
  const op = requireField(patch, 'op');
  const path = parsePath(requireField(patch, 'path'));
  if (op === 'add' || op === 'replace') return applyAt(doc, path, op, requireField(patch, 'value'));
  if (op === 'remove') return applyAt(doc, path, 'remove', undefined);
  if (op === 'test') {
    const expected = requireField(patch, 'value');
    if (!equal(getAt(doc, path), expected)) throw builtinError(NAME, 'test operation failed');
    return doc;
  }
  if (op === 'copy') {
    const from = parsePath(requireField(patch, 'from'));
    return applyAt(doc, path, 'add', getAt(doc, from));
  }
  if (op === 'move') {
    const from = parsePath(requireField(patch, 'from'));
    if (isProperPrefix(from, path)) throw builtinError(NAME, 'cannot move into own child');
    const val = getAt(doc, from);
    const removed = applyAt(doc, from, 'remove', undefined);
    return applyAt(removed, path, 'add', val);
  }
  throw builtinError(NAME, `unsupported op: ${String(op)}`);
}

function builtinJsonPatch([doc, rawPatches]) {
  const patches = operandOf(NAME, 2, rawPatches, 'array');
  let cur = doc;
  for (const patch of patches) cur = applyOne(cur, patch);
  return cur;
}

function builtinPointerEscape([raw]) {
  const s = operandOf('json.pointer_escape', 1, raw, 'string');
  return s.split('~').join('~0').split('/').join('~1');
}

defineBuiltin('json.patch', { fn: builtinJsonPatch });
defineBuiltin('json.pointer_escape', { fn: builtinPointerEscape });
