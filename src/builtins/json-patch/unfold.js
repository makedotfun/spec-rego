// The object and set side of unfolding an edit tree along a path: a child already recorded is used (an error if it was
// deleted), else it is looked up in the original value and recorded as a new child, so the tree grows along the path.
// A set collapses first when its key is a composite value, as its elements are their own keys.
//
// Derived from OPA v1.23.0 internal/edittree/edittree.go (Apache-2.0, Copyright 2023 The OPA Authors).

import { InternalError } from '../../core/errors.js';
import { keyOf } from '../../core/value.js';
import { fail, find, isComposite, show } from './find.js';

export function unfoldObject(tree, key) {
  const slot = keyOf(key);
  if (tree.childKeys.has(slot)) {
    if (tree.scalars.has(slot)) {
      const term = tree.scalars.get(slot);
      if (term === undefined) throw fail(`cannot unfold the already deleted scalar node for key ${show(key)}`);
      return tree.make(term);
    }
    if (tree.composites.has(slot)) {
      const child = tree.composites.get(slot);
      if (child === undefined) throw fail(`cannot unfold the already deleted composite node for key ${show(key)}`);
      return child;
    }
    throw new InternalError('hash value not found in scalar or composite child maps');
  }
  const found = find(tree.value, [key]);
  if (found !== undefined) return tree.insert(key, found);
  throw fail(`path ${show(key)} does not exist in object term ${show(tree.value)}`);
}

export function unfoldSet(tree, key) {
  if (isComposite(key)) {
    tree.collapse();
  } else {
    const slot = keyOf(key);
    if (tree.childKeys.has(slot) && tree.scalars.has(slot)) {
      const term = tree.scalars.get(slot);
      return term === undefined ? null : tree.make(term);
    }
  }
  const found = find(tree.value, [key]);
  if (found !== undefined) return tree.insert(key, found);
  throw fail(`path ${typeof key === 'string' ? key : show(key)} does not exist in set term ${show(tree.value)}`);
}
