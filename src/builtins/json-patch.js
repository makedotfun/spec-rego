// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape.
// A path is a JSON Pointer string (the leading slash may be omitted) or an array of segments of any
// value; a set is addressed by its elements, so adding to a set needs the value to be the segment.

import { isInteger, toBigInt } from '../core/number.js';
import { builtinError, operandElementError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { RegoObject, RegoSet, arrayOf, equal, isNumber, objectOf, setOf } from '../core/value.js';

const NAME = 'json.patch';
const MISSING = Symbol('missing');

function fail(message) {
  throw builtinError(NAME, message);
}

function segmentsOf(path) {
  if (Array.isArray(path)) return path;
  if (typeof path !== 'string') fail('path must be a string or an array');
  if (path === '') return [];
  const parts = path.split('/');
  if (parts[0] === '') parts.shift();
  return parts.map((part) => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

// The array index a segment names, or null: a whole number, or its plain decimal text.
function indexOf(segment) {
  if (isNumber(segment)) {
    if (!isInteger(segment)) return null;
    const n = toBigInt(segment);
    return n === null || n < 0n || n > 9007199254740991n ? null : Number(n);
  }
  if (typeof segment === 'string' && /^(?:0|[1-9][0-9]*)$/.test(segment)) return Number(segment);
  return null;
}

function storedElement(set, segment) {
  for (const element of set.values()) if (equal(element, segment)) return element;
  return MISSING;
}

function getPath(doc, segments) {
  let current = doc;
  for (const segment of segments) {
    if (current instanceof RegoObject) {
      if (!current.has(segment)) return MISSING;
      current = current.get(segment);
    } else if (Array.isArray(current)) {
      const index = indexOf(segment);
      if (index === null || index >= current.length) return MISSING;
      current = current[index];
    } else if (current instanceof RegoSet) {
      const element = storedElement(current, segment);
      if (element === MISSING) return MISSING;
      current = element;
    } else return MISSING;
  }
  return current;
}

// The final step of an operation on a container: returns the new container.
function applyFinalObject(doc, segment, op) {
  const has = doc.has(segment);
  if (op.kind === 'test') {
    if (!has || !equal(doc.get(segment), op.value)) fail('test operation failed');
    return doc;
  }
  if ((op.kind === 'remove' || op.kind === 'replace') && !has) fail('path does not exist');
  const pairs = doc.entries().filter(([k]) => !equal(k, segment));
  if (op.kind !== 'remove') pairs.push([segment, op.value]);
  return objectOf(pairs);
}

function applyFinalArray(doc, segment, op) {
  if (segment === '-' && op.kind === 'add') return arrayOf([...doc, op.value]);
  const index = indexOf(segment);
  if (index === null) fail('invalid array index');
  if (op.kind === 'add') {
    if (index > doc.length) fail('array index out of bounds');
    return arrayOf([...doc.slice(0, index), op.value, ...doc.slice(index)]);
  }
  if (index >= doc.length) fail('path does not exist');
  if (op.kind === 'test') {
    if (!equal(doc[index], op.value)) fail('test operation failed');
    return doc;
  }
  const items = [...doc];
  if (op.kind === 'remove') items.splice(index, 1);
  else items[index] = op.value;
  return arrayOf(items);
}

function applyFinalSet(doc, segment, op) {
  const element = storedElement(doc, segment);
  const has = element !== MISSING;
  if (op.kind === 'test') {
    if (!has || !equal(element, op.value)) fail('test operation failed');
    return doc;
  }
  if (op.kind === 'add') {
    if (!equal(segment, op.value)) fail('value does not match set element');
    return setOf([...doc.values(), op.value]);
  }
  if (!has) fail('path does not exist');
  const rest = doc.values().filter((el) => !equal(el, segment));
  if (op.kind === 'replace') rest.push(op.value);
  return setOf(rest);
}

function applyFinal(doc, segment, op) {
  if (doc instanceof RegoObject) return applyFinalObject(doc, segment, op);
  if (Array.isArray(doc)) return applyFinalArray(doc, segment, op);
  if (doc instanceof RegoSet) return applyFinalSet(doc, segment, op);
  return fail('path does not exist');
}

// An operation applied at `segments` under `doc`, rebuilding the containers along the way.
function applyAt(doc, segments, op) {
  if (segments.length === 0) {
    if (op.kind === 'add' || op.kind === 'replace') return op.value;
    if (op.kind === 'remove') return null;
    if (!equal(doc, op.value)) fail('test operation failed');
    return doc;
  }
  const [segment, ...rest] = segments;
  if (rest.length === 0) return applyFinal(doc, segment, op);
  if (doc instanceof RegoObject) {
    if (!doc.has(segment)) fail('path does not exist');
    const child = applyAt(doc.get(segment), rest, op);
    return objectOf(doc.entries().map(([k, v]) => [k, equal(k, segment) ? child : v]));
  }
  if (Array.isArray(doc)) {
    const index = indexOf(segment);
    if (index === null || index >= doc.length) fail('path does not exist');
    const items = [...doc];
    items[index] = applyAt(doc[index], rest, op);
    return arrayOf(items);
  }
  if (doc instanceof RegoSet) {
    const element = storedElement(doc, segment);
    if (element === MISSING) fail('path does not exist');
    const child = applyAt(element, rest, op);
    return setOf(doc.values().map((el) => (equal(el, segment) ? child : el)));
  }
  return fail('path does not exist');
}

const OPS = ['add', 'remove', 'replace', 'move', 'copy', 'test'];

function applyOperation(doc, operation) {
  const op = operation.get('op');
  if (typeof op !== 'string' || !OPS.includes(op)) fail(`invalid op ${String(op)}`);
  if (!operation.has('path')) fail('missing path');
  const path = segmentsOf(operation.get('path'));
  if (op === 'move' || op === 'copy') {
    if (!operation.has('from')) fail('missing from');
    const from = segmentsOf(operation.get('from'));
    const value = getPath(doc, from);
    if (value === MISSING) fail('from path does not exist');
    if (op === 'copy') return applyAt(doc, path, { kind: 'add', value });
    if (equal(arrayOf(from), arrayOf(path))) return doc;
    if (path.length > from.length && from.every((seg, i) => equal(seg, path[i]))) {
      fail('cannot move a value into its own child');
    }
    return applyAt(applyAt(doc, from, { kind: 'remove' }), path, { kind: 'add', value });
  }
  if (op !== 'remove' && !operation.has('value')) fail('missing value');
  return applyAt(doc, path, { kind: op, value: operation.get('value') });
}

function jsonPatch(doc, patch) {
  operandOf(NAME, 2, patch, 'array');
  let current = doc;
  for (const operation of patch) {
    if (!(operation instanceof RegoObject)) {
      throw operandElementError(NAME, 2, patch, operation, 'object');
    }
    current = applyOperation(current, operation);
  }
  return current;
}

defineBuiltin(NAME, { fn: ([doc, patch]) => jsonPatch(doc, patch) });
defineBuiltin('json.pointer_escape', {
  fn: ([text]) => {
    operandOf('json.pointer_escape', 1, text, 'string');
    return text.replaceAll('~', '~0').replaceAll('/', '~1');
  },
});
