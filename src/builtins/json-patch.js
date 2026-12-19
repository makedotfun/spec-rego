// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included)
// and json.pointer_escape.
//
// A patch path is either a string or an array of segments. A string path
// is split on "/": a leading slash is dropped, so "/foo/bar" and
// "foo/bar" address the same location, "/" addresses the empty-string
// key, and "" addresses the whole document. Each string segment is
// unescaped as a JSON Pointer segment ("~1" is "/", then "~0" is "~").
// An array path's elements are the segments themselves, so non-string
// object keys and set elements can be addressed directly.
//
// Segments are read against the container they address: an object key is
// the segment itself, an array segment is a decimal index ("-" appends,
// for add only), and a set segment is an element of the set, whose value
// is itself. Adding into a set therefore requires the added value to
// equal the final segment. Patching inside a set element replaces that
// element with the patched value. Any failure (a missing location, a
// bad index, a failed test, a malformed operation) throws a builtin
// error, which leaves the call undefined unless errors are strict; the
// document is never changed in place.

import { defineBuiltin } from '../core/registry.js';
import { arrayOf, equal, isArray, isNumber, isObject, isSet, objectOf, setOf } from '../core/value.js';
import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandElementError, operandOf } from '../core/operands.js';

const NAME = 'json.patch';
const OPS = ['add', 'remove', 'replace', 'move', 'copy', 'test'];

function fail(message) {
  throw builtinError(NAME, message);
}

function unescape(segment) {
  return segment.split('~1').join('/').split('~0').join('~');
}

function parsePath(path) {
  if (typeof path === 'string') {
    if (path === '') return [];
    const parts = path.split('/');
    if (parts[0] === '') parts.shift();
    return parts.map(unescape);
  }
  if (isArray(path)) return [...path];
  return fail('patch path must be a string or an array');
}

// The array index a segment names, or a failure. `limit` is the largest
// index allowed (the length for add, one less otherwise); "-" names the
// length and is only allowed when `dash` is set.
function arrayIndex(segment, length, limit, dash) {
  if (segment === '-' && dash) return length;
  let index = null;
  if (typeof segment === 'string' && /^(0|[1-9][0-9]*)$/.test(segment)) index = BigInt(segment);
  else if (isNumber(segment) && isInteger(segment)) index = toBigInt(segment);
  if (index === null || index < 0n || index > BigInt(limit)) fail('invalid array index in patch path');
  return Number(index);
}

function setElement(set, segment) {
  return set.values().find((element) => equal(element, segment));
}

function getAt(node, segments) {
  let current = node;
  for (const segment of segments) {
    if (isObject(current)) {
      if (!current.has(segment)) fail('patch path does not exist');
      current = current.get(segment);
    } else if (isArray(current)) {
      current = current[arrayIndex(segment, current.length, current.length - 1, false)];
    } else if (isSet(current)) {
      const element = setElement(current, segment);
      if (element === undefined) fail('patch path does not exist');
      current = element;
    } else {
      fail('patch path does not exist');
    }
  }
  return current;
}

function withObjectValue(object, key, value) {
  const pairs = object.entries().filter(([k]) => !equal(k, key));
  pairs.push([key, value]);
  return objectOf(pairs);
}

function withArrayValue(array, index, value) {
  const items = [...array];
  items[index] = value;
  return arrayOf(items);
}

function withSetElement(set, oldElement, newElement) {
  const elements = set.values().filter((element) => !equal(element, oldElement));
  elements.push(newElement);
  return setOf(elements);
}

function addAt(node, segments, value) {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments;
  if (isObject(node)) {
    if (rest.length === 0) return withObjectValue(node, segment, value);
    if (!node.has(segment)) fail('patch path does not exist');
    return withObjectValue(node, segment, addAt(node.get(segment), rest, value));
  }
  if (isArray(node)) {
    const index = arrayIndex(segment, node.length, node.length, rest.length === 0);
    if (rest.length === 0) {
      const items = [...node];
      items.splice(index, 0, value);
      return arrayOf(items);
    }
    if (index >= node.length) fail('patch path does not exist');
    return withArrayValue(node, index, addAt(node[index], rest, value));
  }
  if (isSet(node)) {
    if (rest.length === 0) {
      if (!equal(segment, value)) fail('added value does not match its path in a set');
      return setOf([...node.values(), value]);
    }
    const element = setElement(node, segment);
    if (element === undefined) fail('patch path does not exist');
    return withSetElement(node, element, addAt(element, rest, value));
  }
  return fail('patch path does not exist');
}

function removeAt(node, segments) {
  const [segment, ...rest] = segments;
  if (isObject(node)) {
    if (!node.has(segment)) fail('patch path does not exist');
    if (rest.length === 0) return objectOf(node.entries().filter(([k]) => !equal(k, segment)));
    return withObjectValue(node, segment, removeAt(node.get(segment), rest));
  }
  if (isArray(node)) {
    const index = arrayIndex(segment, node.length, node.length - 1, false);
    if (rest.length === 0) return arrayOf(node.filter((_, i) => i !== index));
    return withArrayValue(node, index, removeAt(node[index], rest));
  }
  if (isSet(node)) {
    const element = setElement(node, segment);
    if (element === undefined) fail('patch path does not exist');
    if (rest.length === 0) return setOf(node.values().filter((e) => !equal(e, element)));
    return withSetElement(node, element, removeAt(element, rest));
  }
  return fail('patch path does not exist');
}

function replaceAt(node, segments, value) {
  if (segments.length === 0) return value;
  const [segment, ...rest] = segments;
  if (isObject(node)) {
    if (!node.has(segment)) fail('patch path does not exist');
    const child = rest.length === 0 ? value : replaceAt(node.get(segment), rest, value);
    return withObjectValue(node, segment, child);
  }
  if (isArray(node)) {
    const index = arrayIndex(segment, node.length, node.length - 1, false);
    const child = rest.length === 0 ? value : replaceAt(node[index], rest, value);
    return withArrayValue(node, index, child);
  }
  if (isSet(node)) {
    const element = setElement(node, segment);
    if (element === undefined) fail('patch path does not exist');
    if (rest.length === 0) {
      if (!equal(segment, value)) fail('replaced value does not match its path in a set');
      return node;
    }
    return withSetElement(node, element, replaceAt(element, rest, value));
  }
  return fail('patch path does not exist');
}

function samePath(a, b) {
  return a.length === b.length && a.every((segment, i) => equal(segment, b[i]));
}

function isProperPrefix(prefix, path) {
  return prefix.length < path.length && prefix.every((segment, i) => equal(segment, path[i]));
}

function field(operation, key) {
  if (!operation.has(key)) fail(`patch operation is missing "${key}"`);
  return operation.get(key);
}

function applyOperation(document, operation) {
  const op = field(operation, 'op');
  if (typeof op !== 'string' || !OPS.includes(op)) fail('invalid patch operation');
  const path = parsePath(field(operation, 'path'));
  if (op === 'add') return addAt(document, path, field(operation, 'value'));
  if (op === 'replace') return replaceAt(document, path, field(operation, 'value'));
  if (op === 'remove') {
    if (path.length === 0) fail('cannot remove the whole document');
    return removeAt(document, path);
  }
  if (op === 'test') {
    if (!equal(getAt(document, path), field(operation, 'value'))) fail('test operation failed');
    return document;
  }
  const from = parsePath(field(operation, 'from'));
  const value = getAt(document, from);
  if (op === 'copy') return addAt(document, path, value);
  // move: remove at `from`, then add at `path` in the result.
  if (samePath(from, path)) return document;
  if (from.length === 0 || isProperPrefix(from, path)) fail('cannot move a value into its own child');
  return addAt(removeAt(document, from), path, value);
}

defineBuiltin('json.patch', {
  fn: ([document, patches]) => {
    operandOf(NAME, 2, patches, 'array');
    let result = document;
    for (const operation of patches) {
      if (!isObject(operation)) throw operandElementError(NAME, 2, patches, operation, 'object');
      result = applyOperation(result, operation);
    }
    return result;
  },
});

defineBuiltin('json.pointer_escape', {
  fn: ([text]) => {
    operandOf('json.pointer_escape', 1, text, 'string');
    return text.split('~').join('~0').split('/').join('~1');
  },
});
