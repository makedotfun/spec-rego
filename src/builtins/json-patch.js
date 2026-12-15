// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape. Its row is in
// DESIGN.md "Leaves"; semantics are OPA v1.23.0's (v1/topdown/json.go over its internal jsonpatch, itself the
// RFC 6902 operations adapted to ast.Value):
//
// - Operand 2 must be an array of operation objects, applied in order; the first operation that does not apply
//   fails the whole call. An operation names "op" (add, remove, replace, move, copy or test) and "path"; add,
//   replace and test also carry "value", move and copy also carry "from". Unrecognized members are ignored.
// - A path is a string or an array of segments. A string is a JSON Pointer (RFC 6901): "" names the whole
//   document, otherwise one leading "/" is dropped if present (OPA's set examples write "foo/b"), the rest is
//   cut on "/" and each segment unescapes `~1` to `/` then `~0` to `~`. An array path's segments are values as
//   they stand, matched against object keys and set elements by value; a number segment indexes an array.
// - add inserts into an array (index 0..len, or "-" to append), sets an object member whether or not it was
//   there, and adds a set element, whose path segment must be the value itself. remove and replace need their
//   target to exist (replacing a set element swaps it for the value); test needs the target to exist and equal
//   "value". move is remove at "from" then add at "path" (never into its own child); copy is add of the value
//   at "from". Every intermediate segment must exist: missing objects are not created recursively, and a scalar
//   has no children. The root may be added to, replaced, tested and copied from, but not removed or moved.
// - json.pointer_escape escapes one segment for a string path: `~` to `~0`, then `/` to `~1`.

import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandElementError, operandOf, operandTypeError } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { arrayOf, isArray, isNumber, isObject, isSet, keyOf, objectOf, setOf } from '../core/value.js';

const NAME = 'json.patch';

// A path's segments: a string's pointer segments, an array's elements as they stand, anything else refused.
function segmentsOf(path) {
  if (isArray(path)) return path;
  if (typeof path !== 'string') throw builtinError(NAME, 'path must be string or array');
  if (path === '') return [];
  const body = path.startsWith('/') ? path.slice(1) : path;
  return body.split('/').map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

// The path as written, for an error message: a string as itself, an array path's string segments joined.
function pathText(path) {
  return typeof path === 'string' ? path : `/${path.map((s) => (typeof s === 'string' ? s : '?')).join('/')}`;
}

function missing(op, path) {
  return builtinError(NAME, `${op} operation does not apply: doc is missing path: ${pathText(path)}: missing value`);
}

// An array index from a segment: a plain decimal string or an integer number, else null. "-" is the caller's.
function indexOf(segment) {
  if (typeof segment === 'string') {
    if (!/^(0|[1-9][0-9]*)$/.test(segment)) return null;
    const n = Number(segment);
    return Number.isSafeInteger(n) ? n : null;
  }
  if (isNumber(segment) && isInteger(segment)) {
    const n = toBigInt(segment);
    if (n !== null && n >= 0n && n <= BigInt(Number.MAX_SAFE_INTEGER)) return Number(n);
  }
  return null;
}

// The child of `value` at `segment`, or undefined when there is none (no Rego value is undefined).
function childOf(value, segment) {
  if (isObject(value)) return value.get(segment);
  if (isSet(value)) return value.has(segment) ? value.values().find((v) => keyOf(v) === keyOf(segment)) : undefined;
  if (isArray(value)) {
    const i = indexOf(segment);
    return i !== null && i < value.length ? value[i] : undefined;
  }
  return undefined;
}

// The value at a whole path, or undefined when any segment is missing.
function valueAt(doc, segments) {
  let value = doc;
  for (const segment of segments) {
    value = childOf(value, segment);
    if (value === undefined) return undefined;
  }
  return value;
}

// `value` with its child at `segment` replaced by `child`, or with that child removed when `child` is
// undefined. Sets collapse duplicates. The caller knows the child exists or is being added to object or set.
function withChild(value, segment, child) {
  if (isObject(value)) {
    const pairs = value.entries().filter(([k]) => keyOf(k) !== keyOf(segment));
    if (child !== undefined) pairs.push([segment, child]);
    return objectOf(pairs);
  }
  if (isSet(value)) {
    const kept = value.values().filter((v) => keyOf(v) !== keyOf(segment));
    if (child !== undefined) kept.push(child);
    return setOf(kept);
  }
  const items = [...value];
  if (child === undefined) items.splice(indexOf(segment), 1);
  else items[indexOf(segment)] = child;
  return arrayOf(items);
}

// Add `value` at `segments` of `doc` (RFC 6902 section 4.1, sets as in the header). Move and copy add under
// their own names in errors.
function addAt(doc, segments, value, op, path) {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments;
  if (rest.length > 0) {
    const child = childOf(doc, segment);
    if (child === undefined) throw missing(op, path);
    return withChild(doc, segment, addAt(child, rest, value, op, path));
  }
  if (isObject(doc)) return withChild(doc, segment, value);
  if (isSet(doc)) {
    if (keyOf(segment) !== keyOf(value)) throw missing(op, path);
    return setOf([...doc.values(), value]);
  }
  if (isArray(doc)) {
    const i = segment === '-' ? doc.length : indexOf(segment);
    if (i === null || i > doc.length) throw missing(op, path);
    const items = [...doc];
    items.splice(i, 0, value);
    return arrayOf(items);
  }
  throw missing(op, path);
}

// Remove the value at `segments` of `doc`, which must exist; the root cannot be removed.
function removeAt(doc, segments, op, path) {
  if (segments.length === 0) throw missing(op, path);
  const [segment, ...rest] = segments;
  const child = childOf(doc, segment);
  if (child === undefined) throw missing(op, path);
  if (rest.length === 0) return withChild(doc, segment, undefined);
  return withChild(doc, segment, removeAt(child, rest, op, path));
}

// Replace the value at `segments` of `doc`, which must exist; a set element is swapped for the new value.
function replaceAt(doc, segments, value, path) {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments;
  const child = childOf(doc, segment);
  if (child === undefined) throw missing('replace', path);
  if (rest.length > 0) return withChild(doc, segment, replaceAt(child, rest, value, path));
  return withChild(doc, segment, value);
}

function isPrefix(prefix, segments) {
  return prefix.length <= segments.length && prefix.every((s, i) => keyOf(s) === keyOf(segments[i]));
}

// One operation object applied to `doc`.
function applyOp(doc, operation) {
  const op = operation.get('op');
  if (typeof op !== 'string') throw builtinError(NAME, 'operation does not have an "op" string');
  if (!['add', 'remove', 'replace', 'move', 'copy', 'test'].includes(op)) {
    throw builtinError(NAME, `unexpected kind: ${op}`);
  }
  const path = operation.get('path');
  if (path === undefined) throw builtinError(NAME, `${op} operation does not have a "path"`);
  const segments = segmentsOf(path);
  if (op === 'remove') return removeAt(doc, segments, op, path);
  if (op === 'move' || op === 'copy') {
    const from = operation.get('from');
    if (from === undefined) throw builtinError(NAME, `${op} operation does not have a "from"`);
    const fromSegments = segmentsOf(from);
    const value = valueAt(doc, fromSegments);
    if (value === undefined) throw missing(op, from);
    if (op === 'copy') return addAt(doc, segments, value, op, path);
    if (fromSegments.length < segments.length && isPrefix(fromSegments, segments)) throw missing(op, path);
    return addAt(removeAt(doc, fromSegments, op, from), segments, value, op, path);
  }
  const value = operation.get('value');
  if (value === undefined) throw builtinError(NAME, `${op} operation does not have a "value"`);
  if (op === 'add') return addAt(doc, segments, value, op, path);
  if (op === 'replace') return replaceAt(doc, segments, value, path);
  const actual = valueAt(doc, segments);
  if (actual === undefined) throw missing(op, path);
  if (keyOf(actual) !== keyOf(value)) {
    throw builtinError(NAME, `test operation does not apply: value at path ${pathText(path)} does not match`);
  }
  return doc;
}

function jsonPatch([doc, patch]) {
  if (!isArray(patch)) throw operandTypeError(NAME, 2, patch, 'array');
  let result = doc;
  for (const operation of patch) {
    if (!isObject(operation)) throw operandElementError(NAME, 2, patch, operation, 'object');
    result = applyOp(result, operation);
  }
  return result;
}

function pointerEscape([segment]) {
  operandOf('json.pointer_escape', 1, segment, 'string');
  return segment.replaceAll('~', '~0').replaceAll('/', '~1');
}

defineBuiltin('json.patch', { fn: jsonPatch });
defineBuiltin('json.pointer_escape', { fn: pointerEscape });
