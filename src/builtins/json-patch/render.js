// Rendering of json.patch's edit tree: fold the base value and every recorded edit into one value (OPA v1.23.0
// internal/edittree/edittree.go, EditTree.Render and its per-type helpers); Open Policy Agent is copyright The OPA
// Authors, Apache License 2.0 (NOTICE.md).

import { arrayOf, isArray, isObject, isSet, keyOf, objectOf, setOf } from '../../core/value.js';

const idOf = (v) => keyOf(v);

/** Render folds every edit into a value. */
export function renderNode(node) {
  if (node.value === undefined) return undefined;
  if (isObject(node.value)) return renderObject(node);
  if (isSet(node.value)) return renderSet(node);
  if (isArray(node.value)) return renderArray(node);
  return node.value;
}

/** The edited members an object or set node holds: [key, value] pairs, their ids added to `skip`. */
function editedMembers(node, skip, pairs) {
  for (const [id, value] of node.scalars) {
    skip.add(id);
    if (value !== undefined) pairs.push([node.keys.get(id), value]);
  }
  for (const [id, child] of node.composites) {
    skip.add(id);
    if (child !== undefined) pairs.push([node.keys.get(id), renderNode(child)]);
  }
}

function renderObject(node) {
  if (node.keys.size === 0) return node.value;
  const skip = new Set();
  const pairs = [];
  editedMembers(node, skip, pairs);
  for (const [k, v] of node.value.entries()) if (!skip.has(idOf(k))) pairs.push([k, v]);
  return objectOf(pairs);
}

function renderSet(node) {
  if (node.keys.size === 0) return node.value;
  const skip = new Set();
  const pairs = [];
  editedMembers(node, skip, pairs);
  const out = pairs.map(([, v]) => v);
  for (const element of node.value.values()) if (!skip.has(idOf(element))) out.push(element);
  return setOf(out);
}

/** The index of the first uneliminated original element at or after `from`. */
function nextSurvivor(eliminated, from, slot) {
  for (let j = from; j < eliminated.length; j += 1) if (eliminated[j] === 0) return j;
  throw new Error(`too many eliminated indexes in array, expected to find uneliminated index ${slot}`);
}

function renderArray(node) {
  const out = [];
  let original = 0;
  for (let i = 0; i < node.insertions.length; i += 1) {
    if (node.insertions[i] === 0) {
      original = nextSurvivor(node.eliminated, original, i);
      out.push(node.value[original]);
      original += 1;
    } else if (node.scalars.has(i)) out.push(node.scalars.get(i));
    else if (node.composites.has(i)) out.push(renderNode(node.composites.get(i)));
    else throw new Error(`invalid index ${i} does not exist in array`);
  }
  return arrayOf(out);
}
