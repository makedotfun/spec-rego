// The array side of the edit tree: inserting and deleting by index (the children above shift, the bit vectors follow)
// and unfolding an index. Kept as OPA writes it, down to the children of one kind that a move of the other kind
// erases and the original array that an index is looked up in after earlier edits.
//
// Derived from OPA v1.23.0 internal/edittree/edittree.go (Apache-2.0, Copyright 2023 The OPA Authors).

import { InternalError } from '../../core/errors.js';
import { num } from '../../core/number.js';
import { fail, find, show, toIndex } from './find.js';

function insertedAbove(tree, from) {
  const scalarIdx = [];
  const compositeIdx = [];
  for (let i = from; i < tree.insertions.length; i++) {
    if (tree.insertions.element(i) !== 1) continue;
    if (tree.scalars.has(i)) scalarIdx.push(i);
    else if (tree.composites.has(i)) compositeIdx.push(i);
    else throw new InternalError(`invalid index ${i} during Insert operation`);
  }
  return [scalarIdx, compositeIdx];
}

function shiftChildren(tree, scalarIdx, compositeIdx, by) {
  for (const i of scalarIdx) {
    const v = tree.scalars.get(i);
    tree.deleteChildValue(i);
    tree.scalars.set(i + by, v);
  }
  for (const i of compositeIdx) {
    const v = tree.composites.get(i);
    tree.deleteChildValue(i);
    tree.composites.set(i + by, v);
  }
}

export function insertArray(tree, idx, value) {
  const [scalarIdx, compositeIdx] = insertedAbove(tree, idx);
  shiftChildren(tree, scalarIdx.reverse(), compositeIdx.reverse(), 1);
  if (idx === tree.insertions.length) tree.insertions.append(1);
  else tree.insertions.insert(1, idx);
  const child = tree.make(value);
  tree.setChild(idx, value, child);
  return child;
}

export function deleteArray(tree, key) {
  const idx = toIndex(tree.insertions.length, key);
  if (idx < 0 || idx > tree.insertions.length - 1) throw fail('index for array delete out of bounds');
  const deletedChild = tree.composites.get(idx);
  const [scalarIdx, compositeIdx] = insertedAbove(tree, idx + 1);
  tree.deleteChildValue(idx);
  shiftChildren(tree, scalarIdx, compositeIdx, -1);
  if (tree.insertions.element(idx) === 0) {
    const seen = 1 + tree.insertions.zeroesBelow(idx);
    const elim = tree.eliminated.nthZero(seen);
    if (elim < 0) throw new InternalError(`could not successfully eliminate index ${idx} from array`);
    tree.eliminated.set(1, elim);
  }
  tree.insertions.delete(idx);
  return deletedChild;
}

export function unfoldArray(tree, key) {
  const idx = toIndex(tree.insertions.length, key);
  if (tree.scalars.has(idx)) return tree.make(tree.scalars.get(idx));
  if (tree.composites.has(idx)) return tree.composites.get(idx);
  const at = num(BigInt(idx));
  const found = find(tree.value, [at]);
  if (found === undefined) throw fail(`path ${show(at)} does not exist in array term ${show(tree.value)}`);
  tree.delete(at);
  return tree.insert(at, found);
}
