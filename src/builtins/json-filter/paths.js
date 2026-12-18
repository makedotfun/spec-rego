// G03: pointer strings and literal segment arrays address the same tree of Rego keys.
import { operandOf, operandTypeError } from '../../core/operands.js';
import { arrayOf, isArray, isObject, isSet, isString, keyOf, objectOf, setOf } from '../../core/value.js';

function segments(name, path) {
  if (isArray(path)) return path;
  if (!isString(path)) {
    throw operandTypeError(name, 2, path,
      'one of {set, array} containing string paths or array of path segments');
  }
  if (path === '') return [];
  // A path of slashes has one empty key. Decode escapes after splitting, exactly once.
  return path.replace(/^\/+/, '').split('/').map(part => part.replaceAll('~1', '/').replaceAll('~0', '~'));
}

function insert(tree, parts) {
  for (let i = 0; i < parts.length; i++) {
    const key = parts[i];
    const id = keyOf(key);
    let edge = tree.get(id);
    if (edge === undefined) {
      edge = { key, children: new Map() };
      tree.set(id, edge);
    }
    // A terminal edge covers every descendant, independently of insertion order.
    if (i === parts.length - 1) edge.children = null;
    if (edge.children === null) return;
    tree = edge.children;
  }
}

// Undefined here means omit the member; null and false are ordinary Rego values.
function select(value, edge, remove) {
  if (edge === undefined) return remove ? value : undefined;
  if (edge.children === null) return remove ? undefined : value;
  return project(value, edge.children, remove);
}

function projectObject(value, tree, remove) {
  const pairs = [];
  // For equal keys, filter keeps the spelling from the larger side (source on ties).
  const pathKeys = !remove && tree.size > value.size;
  for (const [key, item] of value) {
    const edge = tree.get(keyOf(key));
    const next = select(item, edge, remove);
    if (next !== undefined) pairs.push([pathKeys ? edge.key : key, next]);
  }
  return objectOf(pairs);
}

function project(value, tree, remove) {
  if (isObject(value)) return projectObject(value, tree, remove);
  const array = isArray(value);
  if (!array && !isSet(value)) return value;
  const members = [];
  // Set members are their own keys. Array keys are strings, before any compaction.
  let index = 0;
  for (const item of value) {
    const key = array ? String(index++) : item;
    const next = select(item, tree.get(keyOf(key)), remove);
    if (next !== undefined) members.push(next);
  }
  return array ? arrayOf(members) : setOf(members);
}

export function applyPaths([source, paths], name, remove) {
  operandOf(name, 1, source, 'object');
  const tree = new Map();
  for (const path of operandOf(name, 2, paths, 'set', 'array')) insert(tree, segments(name, path));
  return projectObject(source, tree, remove);
}
