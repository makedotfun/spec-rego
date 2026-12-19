// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included), json.pointer_escape. Its row is in
// DESIGN.md "Leaves".
//
// OPA's builtinJSONPatch (topdown/json.go applyPatches over internal/edittree) applies the patches in order to the
// document: a patch is an object with "path" (checked first) and a string "op"; a path is a JSON pointer, every
// leading `/` dropped, cut on `/`, each segment unescaped `~1` to `/` then `~0` to `~`, the empty string the whole
// document, or an array of segments as they are. A segment names an object's key, a set's element or an array's
// index: a number or a decimal string (no leading zeros, `-` the end for an insertion). add inserts or replaces
// (into a set the segment must equal the value), remove deletes, replace deletes then inserts, move and copy read
// "from" first, test compares. Any failure is an eval_builtin_error in edittree's words; in non-strict mode that
// leaves the call undefined.

import { defineBuiltin } from '../core/registry.js';
import { builtinError, operandError, operandOf, operandTypeError } from '../core/operands.js';
import { textOf } from '../core/text.js';
import {
  arrayOf, equal, isArray, isNumber, isObject, isSet, isString, objectOf, setOf, typeName,
} from '../core/value.js';

const NAME = 'json.patch';
const fail = (message) => builtinError(NAME, message);
const DELETED = Symbol('deleted document');
const GO_TYPE = { null: 'ast.Null', boolean: 'ast.Boolean', number: 'ast.Number', string: 'ast.String' };
const scalarText = (v) => `found value: ${textOf(v)} (type: ${GO_TYPE[typeName(v)]})`;
const INT64 = /^[+-]?[0-9]+$/;
const inInt64 = (text) => INT64.test(text) && BigInt(text) <= 0x7fffffffffffffffn && BigInt(text) >= -0x8000000000000000n;

const unescapeSegment = (seg) => seg.replaceAll('~1', '/').replaceAll('~0', '~');

function segmentsOf(path) {
  if (isArray(path)) return path;
  if (!isString(path)) {
    throw operandError(NAME, 2, `must be one of {set, array} containing string paths or array of path segments but got ${typeName(path)}`);
  }
  return path === '' ? [] : path.replace(/^\/+/, '').split('/').map(unescapeSegment);
}

/** edittree's toIndex: the array index a segment names, `-` being `length`. */
function indexOf(seg, length) {
  if (isNumber(seg)) {
    if (!inInt64(seg.text)) throw fail('invalid number type for indexing');
    return Number(seg.text);
  }
  if (!isString(seg)) throw fail('invalid type for indexing');
  if (seg === '-') return length;
  if (!inInt64(seg)) throw fail('invalid string for indexing');
  if (seg !== '0' && seg.startsWith('0')) throw fail('leading zeros are not allowed in JSON paths');
  return Number(seg);
}

// One step of edittree's Unfold: the child of `v` under `seg` and the function giving `v` with that child replaced.
function stepInto(v, seg) {
  if (v === DELETED) throw fail('nil value encountered where composite value was expected');
  if (isObject(v)) {
    if (!v.has(seg)) throw fail(`path ${textOf(seg)} does not exist in object term ${textOf(v)}`);
    return { child: v.get(seg), put: (c) => objectOf(v.entries().map(([k, x]) => (equal(k, seg) ? [k, c] : [k, x]))) };
  }
  if (isSet(v)) {
    if (!v.has(seg)) throw fail(`path ${textOf(seg)} does not exist in set term ${textOf(v)}`);
    const child = v.values().find((x) => equal(x, seg));
    return { child, put: (c) => setOf(v.values().map((x) => (x === child ? c : x))) };
  }
  if (isArray(v)) {
    const idx = indexOf(seg, v.length);
    if (idx < 0 || idx >= v.length) throw fail(`path ${idx} does not exist in array term ${textOf(v)}`);
    return { child: v[idx], put: (c) => arrayOf(v.map((x, i) => (i === idx ? c : x))) };
  }
  throw fail(`expected composite type for path ${textOf(seg)}, ${scalarText(v)}`);
}

/** The value at `path` in `doc` (edittree's RenderAtPath). */
function valueAt(doc, path) {
  return path.reduce((v, seg) => stepInto(v, seg).child, doc);
}

/** `doc` with the value at `path` replaced by `edit` of it. */
function edited(doc, path, edit) {
  if (path.length === 0) return edit(doc);
  const { child, put } = stepInto(doc, path[0]);
  return put(edited(child, path.slice(1), edit));
}

// edittree's Insert into one node.
function inserted(parent, seg, value) {
  if (isObject(parent)) return objectOf([...parent.entries(), [seg, value]]);
  if (isSet(parent)) {
    if (!equal(seg, value)) throw fail(`set key ${textOf(seg)} does not equal value to be inserted ${textOf(value)}`);
    return setOf([...parent.values(), value]);
  }
  if (isArray(parent)) {
    const idx = indexOf(seg, parent.length);
    if (idx < 0 || idx > parent.length) throw fail('index for array insertion out of bounds');
    return arrayOf([...parent.slice(0, idx), value, ...parent.slice(idx)]);
  }
  if (parent === DELETED) throw fail('deleted node encountered during insert operation');
  throw fail(`expected composite type, ${scalarText(parent)}`);
}

// edittree's Delete from one node.
function deleted(parent, seg) {
  if (isObject(parent) || isSet(parent)) {
    if (!parent.has(seg)) throw fail(`cannot delete child key ${textOf(seg)} that does not exist`);
    if (isSet(parent)) return setOf(parent.values().filter((x) => !equal(x, seg)));
    return objectOf(parent.entries().filter(([k]) => !equal(k, seg)));
  }
  if (isArray(parent)) {
    const idx = indexOf(seg, parent.length);
    if (idx < 0 || idx >= parent.length) throw fail('index for array delete out of bounds');
    return arrayOf([...parent.slice(0, idx), ...parent.slice(idx + 1)]);
  }
  if (parent === DELETED) throw fail('deleted node encountered during delete operation');
  throw fail(`expected composite type, ${scalarText(parent)}`);
}

const insertAt = (doc, path, value) => (path.length === 0
  ? value
  : edited(doc, path.slice(0, -1), (parent) => inserted(parent, path[path.length - 1], value)));

const deleteAt = (doc, path) => (path.length === 0
  ? DELETED
  : edited(doc, path.slice(0, -1), (parent) => deleted(parent, path[path.length - 1])));

function attribute(patch, name) {
  const v = patch.get(name);
  if (v === undefined) throw fail(`missing required attribute '${name}'`);
  return v;
}

function isPrefix(from, path) {
  return from.length < path.length && from.every((seg, i) => equal(seg, path[i]));
}

// move: the chunk is rendered and deleted before the insertion, so a move into the moved value's own subtree
// unfolds a node edittree has already deleted.
function moved(doc, from, path) {
  const chunk = valueAt(doc, from);
  const removed = deleteAt(doc, from);
  if (from.length > 0 && isPrefix(from, path)) {
    const kind = isArray(chunk) || isObject(chunk) || isSet(chunk) ? 'composite' : 'scalar';
    throw fail(`cannot unfold the already deleted ${kind} node for key ${textOf(from[from.length - 1])}`);
  }
  return insertAt(removed, path, chunk);
}

function tested(doc, path, patch) {
  const chunk = valueAt(doc, path);
  const value = attribute(patch, 'value');
  if (chunk === DELETED || !equal(chunk, value)) {
    throw fail(`value from EditTree != patch value.\n\nExpected: ${textOf(value)}\n\nFound: ${chunk === DELETED ? '<nil>' : textOf(chunk)}`);
  }
  return doc;
}

const OPS = {
  add: (doc, path, patch) => insertAt(doc, path, attribute(patch, 'value')),
  remove: (doc, path) => deleteAt(doc, path),
  replace: (doc, path, patch) => {
    const removed = deleteAt(doc, path);
    return insertAt(removed, path, attribute(patch, 'value'));
  },
  move: (doc, path, patch) => moved(doc, segmentsOf(attribute(patch, 'from')), path),
  copy: (doc, path, patch) => insertAt(doc, path, valueAt(doc, segmentsOf(attribute(patch, 'from')))),
  test: tested,
};

function applyPatch(doc, patch) {
  if (!isObject(patch)) throw fail('must be an array of JSON-Patch objects, but at least one element is not an object');
  const pathTerm = attribute(patch, 'path');
  const op = attribute(patch, 'op');
  if (!isString(op)) throw fail(`attribute 'op' must be a string but found: ${typeName(op)}`);
  const path = segmentsOf(pathTerm);
  if (!Object.hasOwn(OPS, op)) throw fail(`unrecognized op: '${op}'`);
  return OPS[op](doc, path, patch);
}

defineBuiltin('json.patch', {
  fn: ([doc, patches]) => {
    const result = operandOf(NAME, 2, patches, 'array').reduce(applyPatch, doc);
    return result === DELETED ? undefined : result;
  },
});

defineBuiltin('json.pointer_escape', {
  fn: ([s]) => {
    if (!isString(s)) throw operandTypeError('json.pointer_escape', 1, s, 'string');
    return s.replaceAll('~', '~0').replaceAll('/', '~1');
  },
});
