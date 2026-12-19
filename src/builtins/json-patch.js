// L064-json-patch: json.patch (RFC 6902 over Rego values, sets included) and json.pointer_escape.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';
import { textOf } from '../core/text.js';
import { equal, isObject, isString, typeName } from '../core/value.js';
import { parsePatchPath } from './json-patch/path.js';
import { deleteAtPath, getAtPath, insertAtPath } from './json-patch/tree.js';

function requireAttr(obj, attr, name) {
  const val = obj.get(attr);
  if (val === undefined) throw builtinError(name, `missing required attribute '${attr}'`);
  return val;
}

function applyTest(doc, path, obj, name) {
  const chunk = getAtPath(doc, path, name);
  const expected = requireAttr(obj, 'value', name);
  if (!equal(chunk, expected)) {
    throw builtinError(name, `value from EditTree != patch value.\n\nExpected: ${textOf(expected)}\n\nFound: ${textOf(chunk)}`);
  }
  return doc;
}

function applyMoveOrCopy(doc, op, path, obj, name) {
  const fromRaw = requireAttr(obj, 'from', name);
  const fromPath = parsePatchPath(fromRaw, name);
  const chunk = getAtPath(doc, fromPath, name);
  const base = op === 'move' ? deleteAtPath(doc, fromPath, name) : doc;
  return insertAtPath(base, path, chunk, name);
}

function applyOnePatch(doc, opObj, name) {
  if (!isObject(opObj)) {
    throw builtinError(name, 'must be an array of JSON-Patch objects, but at least one element is not an object');
  }
  const pathRaw = requireAttr(opObj, 'path', name);
  const opRaw = requireAttr(opObj, 'op', name);
  if (!isString(opRaw)) {
    throw builtinError(name, `attribute 'op' must be a string but found: ${typeName(opRaw)}`);
  }
  const path = parsePatchPath(pathRaw, name);
  if (opRaw === 'add') return insertAtPath(doc, path, requireAttr(opObj, 'value', name), name);
  if (opRaw === 'remove') return deleteAtPath(doc, path, name);
  if (opRaw === 'replace') {
    const removed = deleteAtPath(doc, path, name);
    return insertAtPath(removed, path, requireAttr(opObj, 'value', name), name);
  }
  if (opRaw === 'move' || opRaw === 'copy') return applyMoveOrCopy(doc, opRaw, path, opObj, name);
  if (opRaw === 'test') return applyTest(doc, path, opObj, name);
  throw builtinError(name, `unrecognized op: '${opRaw}'`);
}

function jsonPatch(args, bctx) {
  const operations = operandOf(bctx.name, 2, args[1], 'array');
  let doc = args[0];
  for (let i = 0; i < operations.length; i += 1) {
    doc = applyOnePatch(doc, operations[i], bctx.name);
  }
  return doc;
}

function jsonPointerEscape(args, bctx) {
  const str = operandOf(bctx.name, 1, args[0], 'string');
  return str.replaceAll('~', '~0').replaceAll('/', '~1');
}

defineBuiltin('json.patch', { fn: jsonPatch });
defineBuiltin('json.pointer_escape', { fn: jsonPointerEscape });
