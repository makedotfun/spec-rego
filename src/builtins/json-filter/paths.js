// G03. Match OPA v1.23.0 v1/topdown/json.go and v1/ast/term.go.
// Copyright 2016, 2019 The OPA Authors. Apache-2.0, see NOTICE.md.
// JavaScript implementation using a path trie and an explicit stack for both operations.

import { operandError, operandOf } from '../../core/operands.js';
import { arrayOf, isArray, isObject, isScalar, isSet, keyOf, objectOf, setOf, typeName } from '../../core/value.js';

function segments(name, path) {
  if (isArray(path)) return path;
  if (typeof path !== 'string') {
    const reason = 'must be one of {set, array} containing string paths or array of path segments';
    throw operandError(name, 2, reason + ' but got ' + typeName(path));
  }
  if (path === '') return [];
  // Only the string form decodes pointer escapes. An all-slash path names the empty key.
  return path.replace(/^\/+/, '').split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function insert(root, path) {
  let node = root;
  for (let i = 0; i < path.length; i++) {
    const key = path[i];
    const id = keyOf(key);
    let edge = node.get(id);
    if (!edge) {
      edge = { key, next: new Map() };
      node.set(id, edge);
    }
    // A complete prefix wins over every descendant, in either insertion order.
    if (i === path.length - 1) edge.next = null;
    if (edge.next === null) break;
    node = edge.next;
  }
}

function* children(value) {
  if (isObject(value)) yield* value;
  else if (isSet(value)) {
    for (const item of value) yield [item, item];
  } else {
    for (let i = 0; i < value.length; i++) yield [String(i), value[i]];
  }
}

function frame(value, paths, key) {
  return { key, value, paths, iter: children(value), items: [] };
}

function append(node, key, value) {
  node.items.push(isObject(node.value) ? [key, value] : value);
}

function finish(node) {
  if (isObject(node.value)) return objectOf(node.items);
  return isSet(node.value) ? setOf(node.items) : arrayOf(node.items);
}

function walk(source, paths, keep) {
  const stack = [frame(source, paths)];
  for (;;) {
    const here = stack.at(-1);
    const step = here.iter.next();
    if (step.done) {
      const result = finish(here);
      stack.pop();
      if (!stack.length) return result;
      append(stack.at(-1), here.key, result);
      continue;
    }

    const [key, value] = step.value;
    const match = here.paths.get(keyOf(key));
    if (!match) {
      if (!keep) append(here, key, value);
      continue;
    }
    // OPA takes the key spelling of the larger object for an intersection.
    const usePathKey = keep && isObject(here.value) && here.paths.size > here.value.size;
    const outKey = usePathKey ? match.key : key;
    if (match.next === null) {
      if (keep) append(here, outKey, value);
    } else if (isScalar(value)) {
      // A path can run past a scalar. Both operations preserve that scalar.
      append(here, outKey, value);
    } else {
      stack.push(frame(value, match.next, outKey));
    }
  }
}

export function project(name, [source, paths], keep) {
  operandOf(name, 1, source, 'object');
  operandOf(name, 2, paths, 'set', 'array');
  const root = new Map();
  for (const path of paths) insert(root, segments(name, path));
  return walk(source, root, keep);
}
