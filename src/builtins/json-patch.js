// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape. Its row is in
// DESIGN.md "Leaves".
//
// OPA's topdown/json.go applies the operations to an edit tree (internal/edittree, ported in json-patch/) and renders
// it once at the end, so the answers are the tree's: a path is a "/"-separated string with `~0` and `~1` escapes
// (any run of leading slashes is dropped, "" is the root) or an array of segments of any type; sets are edited by
// their elements; "-" appends to an array; a failed `test`, a missing attribute and every tree error are the
// builtin's eval_builtin_error, in OPA's words. The operations run in order and the first error ends the call.
//
// Derived from OPA v1.23.0 v1/topdown/json.go (Apache-2.0, Copyright 2019 The OPA Authors).

import { builtinError, operandError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { equal, isArray, isObject, isString, typeName } from '../core/value.js';
import { EditTree } from './json-patch/edittree.js';
import { show } from './json-patch/find.js';

const NAME = 'json.patch';

/** parsePath: a JSON pointer string or an array of segments, as the list of segments. */
function parsePath(path) {
  if (isString(path)) {
    if (path === '') return [];
    const unescape = (part) => part.replaceAll('~1', '/').replaceAll('~0', '~');
    return path.replace(/^\/+/, '').split('/').map(unescape);
  }
  if (isArray(path)) return [...path];
  const got = typeName(path);
  throw operandError(NAME, 2, `must be one of {set, array} containing string paths or array of path segments but got ${got}`);
}

const missing = (name) => builtinError(NAME, `missing required attribute '${name}'`);

function required(op, name) {
  if (!op.has(name)) throw missing(name);
  return op.get(name);
}

const source = (op) => parsePath(required(op, 'from'));

const OPS = {
  add(tree, op, path) {
    tree.insertAtPath(path, required(op, 'value'));
  },
  remove(tree, op, path) {
    tree.deleteAtPath(path);
  },
  replace(tree, op, path) {
    tree.deleteAtPath(path);
    tree.insertAtPath(path, required(op, 'value'));
  },
  move(tree, op, path) {
    const from = source(op);
    const chunk = tree.renderAtPath(from);
    tree.deleteAtPath(from);
    tree.insertAtPath(path, chunk);
  },
  copy(tree, op, path) {
    const chunk = tree.renderAtPath(source(op));
    tree.insertAtPath(path, chunk);
  },
  test(tree, op, path) {
    const chunk = tree.renderAtPath(path);
    const value = required(op, 'value');
    if (chunk === undefined || !equal(chunk, value)) {
      throw builtinError(
        NAME,
        `value from EditTree != patch value.\n\nExpected: ${show(value)}\n\nFound: ${show(chunk)}`,
      );
    }
  },
};

function applyPatch(tree, op) {
  if (!isObject(op)) {
    throw builtinError(NAME, 'must be an array of JSON-Patch objects, but at least one element is not an object');
  }
  if (!op.has('path')) throw missing('path');
  if (!op.has('op')) throw missing('op');
  const kind = op.get('op');
  if (!isString(kind)) throw builtinError(NAME, `attribute 'op' must be a string but found: ${typeName(kind)}`);
  const path = parsePath(op.get('path'));
  const apply = Object.hasOwn(OPS, kind) ? OPS[kind] : null;
  if (apply === null) throw builtinError(NAME, `unrecognized op: '${kind}'`);
  apply(tree, op, path);
}

function patch([doc, operations]) {
  operandOf(NAME, 2, operations, 'array');
  const tree = new EditTree(doc);
  for (const op of operations) applyPatch(tree, op);
  return tree.render();
}

defineBuiltin(NAME, { fn: (args) => patch(args) });

defineBuiltin('json.pointer_escape', {
  fn: ([s]) => operandOf('json.pointer_escape', 1, s, 'string').replaceAll('~', '~0').replaceAll('/', '~1'),
});
