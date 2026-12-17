// The RFC 6902 operations of json.patch over the edit tree. Ported from OPA v1.23.0 v1/topdown/json.go
// (applyPatches); Open Policy Agent is copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
//
// Every operation is one object with `op`, `path`, and `value` or `from` as its kind needs; attributes it does not
// know are ignored. An error carries no builtin name yet: the caller wraps a plain Error as an eval_builtin_error
// of json.patch and passes a RegoError (a bad path's operand error) on unchanged.

import { textOf } from '../../core/text.js';
import { equal, isObject, isString, typeName } from '../../core/value.js';
import { patchPathOf } from './paths.js';
import { EditTree } from './tree.js';

function fail(message) {
  throw new Error(message);
}

function requireValue(operation) {
  const value = operation.get('value');
  if (value === undefined) fail("missing required attribute 'value'");
  return value;
}

function requireFrom(operation) {
  const from = operation.get('from');
  if (from === undefined) fail("missing required attribute 'from'");
  return from;
}

function applyOne(tree, op, operation, path) {
  if (op === 'add') {
    tree.insertAtPath(path, requireValue(operation));
    return;
  }
  if (op === 'remove') {
    tree.deleteAtPath(path);
    return;
  }
  if (op === 'replace') {
    tree.deleteAtPath(path);
    tree.insertAtPath(path, requireValue(operation));
    return;
  }
  if (op === 'move' || op === 'copy') {
    const from = patchPathOf(requireFrom(operation));
    const chunk = tree.renderAtPath(from);
    if (op === 'move') tree.deleteAtPath(from);
    tree.insertAtPath(path, chunk);
    return;
  }
  if (op === 'test') {
    const found = tree.renderAtPath(path);
    const value = requireValue(operation);
    // A deleted node renders as Go's nil term: it is equal to nothing, and prints <nil>.
    if (found === undefined || !equal(found, value)) {
      fail(`value from EditTree != patch value.\n\nExpected: ${textOf(value)}\n\nFound: ${found === undefined ? '<nil>' : textOf(found)}`);
    }
    return;
  }
  fail(`unrecognized op: '${op}'`);
}

/** The patched document of `source` under `operations`, or undefined when every operation dropped the root. */
export function applyPatches(source, operations) {
  const tree = new EditTree(source);
  for (const operation of operations) {
    if (!isObject(operation)) fail('must be an array of JSON-Patch objects, but at least one element is not an object');
    const pathTerm = operation.get('path');
    if (pathTerm === undefined) fail("missing required attribute 'path'");
    const op = operation.get('op');
    if (op === undefined) fail("missing required attribute 'op'");
    if (!isString(op)) fail(`attribute 'op' must be a string but found: ${typeName(op)}`);
    applyOne(tree, op, operation, patchPathOf(pathTerm));
  }
  return tree.render();
}
