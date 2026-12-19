// Immutable path read/insert/delete operations matching OPA v1.23.0 internal/edittree.

import { builtinError } from '../../core/operands.js';
import { textOf } from '../../core/text.js';
import { arrayOf, equal, isArray, isObject, isSet, objectOf, setOf, typeName } from '../../core/value.js';
import { toArrayIndex } from './path.js';

const GO_TYPES = { null: 'ast.Null', boolean: 'ast.Boolean', number: 'ast.Number', string: 'ast.String' };

function goTypeOf(v) {
  return GO_TYPES[typeName(v)] ?? typeName(v);
}

function getChild(node, seg, name) {
  if (node === undefined) {
    throw builtinError(name, 'nil value encountered where composite value was expected');
  }
  if (isObject(node)) {
    const val = node.get(seg);
    if (val === undefined) throw builtinError(name, `path ${textOf(seg)} does not exist in object term ${textOf(node)}`);
    return val;
  }
  if (isSet(node)) {
    if (!node.has(seg)) throw builtinError(name, `path ${textOf(seg)} does not exist in set term ${textOf(node)}`);
    return seg;
  }
  if (isArray(node)) {
    const idx = toArrayIndex(node.length, seg, name);
    if (idx < 0 || idx >= node.length) {
      throw builtinError(name, `path ${idx} does not exist in array term ${textOf(node)}`);
    }
    return node[idx];
  }
  throw builtinError(name, `expected composite type for path ${textOf(seg)}, found value: ${textOf(node)} (type: ${goTypeOf(node)})`);
}

export function getAtPath(root, path, name) {
  let curr = root;
  for (let i = 0; i < path.length; i += 1) {
    curr = getChild(curr, path[i], name);
  }
  return curr;
}

function replaceChild(node, seg, updated, name) {
  if (isObject(node)) {
    const pairs = [];
    for (const [k, v] of node.entries()) {
      pairs.push([k, equal(k, seg) ? updated : v]);
    }
    return objectOf(pairs);
  }
  if (isSet(node)) {
    const elems = [];
    for (const el of node.values()) {
      if (!equal(el, seg)) elems.push(el);
    }
    elems.push(updated);
    return setOf(elems);
  }
  const idx = toArrayIndex(node.length, seg, name);
  const next = [...node];
  next[idx] = updated;
  return arrayOf(next);
}

function insertLeaf(node, key, value, name) {
  if (node === undefined) throw builtinError(name, 'deleted node encountered during insert operation');
  if (isObject(node)) {
    const pairs = [...node.entries(), [key, value]];
    return objectOf(pairs);
  }
  if (isSet(node)) {
    if (!equal(key, value)) {
      throw builtinError(name, `set key ${textOf(key)} does not equal value to be inserted ${textOf(value)}`);
    }
    return setOf([...node.values(), value]);
  }
  if (isArray(node)) {
    const idx = toArrayIndex(node.length, key, name);
    if (idx < 0 || idx > node.length) throw builtinError(name, 'index for array insertion out of bounds');
    return arrayOf([...node.slice(0, idx), value, ...node.slice(idx)]);
  }
  throw builtinError(name, `expected composite type, found value: ${textOf(node)} (type: ${goTypeOf(node)})`);
}

export function insertAtPath(node, path, value, name) {
  if (path.length === 0) return value;
  if (path.length === 1) return insertLeaf(node, path[0], value, name);
  const child = getChild(node, path[0], name);
  const updated = insertAtPath(child, path.slice(1), value, name);
  return replaceChild(node, path[0], updated, name);
}

function deleteLeaf(node, key, name) {
  if (node === undefined) throw builtinError(name, 'deleted node encountered during delete operation');
  if (isObject(node)) {
    if (!node.has(key)) throw builtinError(name, `cannot delete child key ${textOf(key)} that does not exist`);
    const pairs = [];
    for (const [k, v] of node.entries()) {
      if (!equal(k, key)) pairs.push([k, v]);
    }
    return objectOf(pairs);
  }
  if (isSet(node)) {
    if (!node.has(key)) throw builtinError(name, `cannot delete child key ${textOf(key)} that does not exist`);
    const elems = [];
    for (const el of node.values()) {
      if (!equal(el, key)) elems.push(el);
    }
    return setOf(elems);
  }
  if (isArray(node)) {
    const idx = toArrayIndex(node.length, key, name);
    if (idx < 0 || idx > node.length - 1) throw builtinError(name, 'index for array delete out of bounds');
    return arrayOf([...node.slice(0, idx), ...node.slice(idx + 1)]);
  }
  throw builtinError(name, `expected composite type, found value: ${textOf(node)} (type: ${goTypeOf(node)})`);
}

export function deleteAtPath(node, path, name) {
  if (path.length === 0) {
    if (node === undefined) throw builtinError(name, 'deleted node encountered during delete operation');
    return undefined;
  }
  if (path.length === 1) return deleteLeaf(node, path[0], name);
  const child = getChild(node, path[0], name);
  const updated = deleteAtPath(child, path.slice(1), name);
  return replaceChild(node, path[0], updated, name);
}
