// Rendering an edit tree back into a value: the original value with each recorded child laid over it, as OPA's
// EditTree.Render builds it.
//
// Derived from OPA v1.23.0 internal/edittree/edittree.go (Apache-2.0, Copyright 2023 The OPA Authors).

import { InternalError } from '../../core/errors.js';
import { arrayOf, isArray, isObject, isSet, keyOf, objectOf, setOf } from '../../core/value.js';

// The changed children of an object or set node as [key, value] pairs (deleted ones left out) and the ids of every
// key the node changed, which the original value's own keys are skipped by.
function changedChildren(e) {
  const pairs = [];
  const skip = new Set();
  for (const [id, term] of e.scalars) {
    skip.add(id);
    if (term !== undefined) pairs.push([e.childKeys.get(id), term]);
  }
  for (const [id, child] of e.composites) {
    skip.add(id);
    if (child !== undefined) pairs.push([e.childKeys.get(id), render(child)]);
  }
  return { pairs, skip };
}

function renderObject(e) {
  if (e.childKeys.size === 0) return e.value;
  const { pairs, skip } = changedChildren(e);
  for (const [k, v] of e.value.entries()) if (!skip.has(keyOf(k))) pairs.push([k, v]);
  return objectOf(pairs);
}

function renderSet(e) {
  if (e.childKeys.size === 0) return e.value;
  const { pairs, skip } = changedChildren(e);
  const out = pairs.map(([, v]) => v);
  for (const k of e.value) if (!skip.has(keyOf(k))) out.push(k);
  return setOf(out);
}

function renderArray(e) {
  const out = [];
  let eIdx = 0;
  for (let i = 0; i < e.insertions.length; i++) {
    if (e.insertions.element(i) === 0) {
      let found = false;
      for (let j = eIdx; j < e.eliminated.length; j++) {
        if (e.eliminated.element(j) === 0) {
          found = true;
          eIdx = j;
          break;
        }
      }
      if (!found) throw new InternalError('too many eliminated indexes in array');
      out.push(e.value[eIdx]);
      eIdx++;
    } else if (e.scalars.has(i)) {
      out.push(e.scalars.get(i));
    } else if (e.composites.has(i)) {
      out.push(render(e.composites.get(i)));
    } else {
      throw new InternalError(`invalid index ${i} does not exist in array`);
    }
  }
  return arrayOf(out);
}

/** The effective value of the tree node `e` (undefined for a deleted node). */
export function render(e) {
  if (e === null || e === undefined) throw new InternalError('nil tree');
  if (e.value === undefined) return undefined;
  if (isObject(e.value)) return renderObject(e);
  if (isSet(e.value)) return renderSet(e);
  if (isArray(e.value)) return renderArray(e);
  return e.value;
}
