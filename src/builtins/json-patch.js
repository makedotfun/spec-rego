// L064. Keep validation in operation order. For example, replace must locate
// and delete the target before checking for a replacement value.
import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { equal, isArray, isObject, typeName } from '../core/value.js';
import { insert, read, remove, render } from './json-patch/edits.js';

function pointerEscape([value], { name }) {
  return operandOf(name, 1, value, 'string').replaceAll('~', '~0').replaceAll('/', '~1');
}

function segments(path) {
  if (isArray(path)) return path;
  if (path === '') return [];
  if (typeof path !== 'string') {
    const expected = 'one of {set, array} containing string paths or array of path segments';
    throw operandError('json.patch', 2, 'must be ' + expected + ' but got ' + typeName(path));
  }
  // Tildes decoded by ~0 must not start another escape.
  return path.replace(/^\/+/, '').split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function required(operation, attr) {
  const value = operation.get(attr);
  if (value === undefined) throw builtinError('json.patch', "missing required attribute '" + attr + "'");
  return value;
}

function check(actual, expected) {
  if (actual !== undefined && equal(actual, expected)) return;
  const found = actual === undefined ? '<nil>' : textOf(actual);
  throw builtinError('json.patch',
    'value from EditTree != patch value.\n\nExpected: ' + textOf(expected) + '\n\nFound: ' + found);
}

function apply(root, operation) {
  if (!isObject(operation)) {
    throw builtinError('json.patch', 'must be an array of JSON-Patch objects, but at least one element is not an object');
  }
  const target = required(operation, 'path');
  const op = required(operation, 'op');
  if (typeof op !== 'string') {
    throw builtinError('json.patch', "attribute 'op' must be a string but found: " + typeName(op));
  }
  const path = segments(target);
  switch (op) {
    case 'remove':
      return remove(root, path);
    case 'replace':
    case 'add':
      if (op === 'replace') root = remove(root, path);
      return insert(root, path, required(operation, 'value'));
    case 'move':
    case 'copy': {
      const from = segments(required(operation, 'from'));
      const value = read(root, from);
      if (op === 'move') root = remove(root, from);
      return insert(root, path, value);
    }
    case 'test':
      check(read(root, path), required(operation, 'value'));
      return root;
    default:
      throw builtinError('json.patch', "unrecognized op: '" + op + "'");
  }
}

function patch([source, operations], { name }) {
  operandOf(name, 2, operations, 'array');
  let root = { base: source };
  for (const operation of operations) root = apply(root, operation);
  return render(root);
}

defineBuiltin('json.patch', { fn: patch });
defineBuiltin('json.pointer_escape', { fn: pointerEscape });
