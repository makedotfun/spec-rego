// The edit tree json.patch applies its operations to: a port of OPA's internal/edittree, bug for bug. A node holds a
// value and, for an object or set, the children changed so far (by key), for an array the children inserted and two
// bit vectors that say which indexes of the original survive. Rendering lays the changes over the original. Many of
// its states and error messages are artefacts of this design (deleted nodes, indexes rewritten after an insert, the
// original array read by its old indexes), and the cases compare them, so each branch is kept.
//
// Where the Go code panics (a nil map written, a deleted node dereferenced) OPA's process dies and no case can record
// an answer; those places throw an InternalError.
//
// Derived from OPA v1.23.0 internal/edittree/edittree.go (Apache-2.0, Copyright 2023 The OPA Authors).

import { InternalError } from '../../core/errors.js';
import { equal, isArray, isObject, isSet, keyOf } from '../../core/value.js';
import { BitVector } from './bits.js';
import { fail, find, goType, isComposite, show, toIndex } from './find.js';
import { insertArray, deleteArray, unfoldArray } from './arrays.js';
import { render } from './render.js';
import { unfoldObject, unfoldSet } from './unfold.js';

// A Go nil map: reading it finds nothing, writing it panics.
const NIL = Object.freeze({
  size: 0,
  has: () => false,
  get: () => undefined,
  delete: () => false,
  clear: () => undefined,
  set() {
    throw new InternalError('assignment to entry in nil map');
  },
  [Symbol.iterator]: () => [][Symbol.iterator](),
});

function deref(e) {
  if (e === null || e === undefined) throw new InternalError('nil pointer dereference');
  return e;
}

export class EditTree {
  constructor(term) {
    this.value = term;
    this.childKeys = NIL;
    this.scalars = NIL;
    this.composites = NIL;
    this.eliminated = null;
    this.insertions = null;
    this.init(term);
  }

  make(term) {
    return new EditTree(term);
  }

  init(term) {
    if (isObject(term) || isSet(term)) {
      this.childKeys = new Map();
      this.scalars = new Map();
      this.composites = new Map();
    } else if (isArray(term)) {
      this.scalars = new Map();
      this.composites = new Map();
      this.eliminated = new BitVector(term.length);
      this.insertions = new BitVector(term.length);
    }
  }

  // Forgets every child (the value was replaced, or a set was collapsed). The maps stay as they were: a nil stays nil.
  clearChildren() {
    this.childKeys.clear();
    this.scalars.clear();
    this.composites.clear();
  }

  deleteChildValue(slot) {
    this.scalars.delete(slot);
    this.composites.delete(slot);
  }

  setChild(slot, value, child) {
    if (isComposite(value)) this.composites.set(slot, child);
    else this.scalars.set(slot, value);
  }

  collapse() {
    this.value = render(this);
    this.clearChildren();
  }

  /** Inserts `value` under `key`; returns the new child node. */
  insert(key, value) {
    if (this.value === undefined) throw fail('deleted node encountered during insert operation');
    const v = this.value;
    if (isObject(v)) return this.insertObject(key, value);
    if (isSet(v)) {
      if (!equal(key, value)) throw fail(`set key ${show(key)} does not equal value to be inserted ${show(value)}`);
      if (isComposite(key)) this.collapse();
      return this.insertSet(key, value);
    }
    if (isArray(v)) {
      const idx = toIndex(this.insertions.length, key);
      if (idx < 0 || idx > this.insertions.length) throw fail('index for array insertion out of bounds');
      return insertArray(this, idx, value);
    }
    throw fail(`expected composite type, found value: ${show(v)} (type: ${goType(v)})`);
  }

  insertObject(key, value) {
    const slot = keyOf(key);
    this.deleteChildValue(slot);
    this.childKeys.set(slot, key);
    const child = new EditTree(value);
    this.setChild(slot, value, child);
    return child;
  }

  insertSet(key, value) {
    const child = new EditTree(value);
    const slot = keyOf(key);
    this.deleteChildValue(slot);
    this.childKeys.set(slot, key);
    this.setChild(slot, value, child);
    return child;
  }

  /** Deletes the child under `key`; returns the removed node (unused by callers). */
  delete(key) {
    if (this.value === undefined) throw fail('deleted node encountered during delete operation');
    const v = this.value;
    if (isObject(v)) return this.deleteObject(key);
    if (isSet(v)) return this.deleteSet(key);
    if (isArray(v)) return deleteArray(this, key);
    throw fail(`expected composite type, found value: ${show(v)} (type: ${goType(v)})`);
  }

  deleteObject(key) {
    const slot = keyOf(key);
    if (this.childKeys.has(slot)) {
      if (this.scalars.has(slot)) {
        const child = this.scalars.get(slot);
        if (child === undefined) throw fail(`cannot delete the already deleted scalar node for key ${show(key)}`);
        this.childKeys.set(slot, key);
        this.scalars.set(slot, undefined);
        return new EditTree(child);
      }
      if (this.composites.has(slot)) {
        const child = this.composites.get(slot);
        if (child === undefined) throw fail(`cannot delete the already deleted composite node for key ${show(key)}`);
        this.childKeys.set(slot, key);
        this.composites.set(slot, undefined);
        return child;
      }
      throw new InternalError('hash value not found in scalar or composite child maps');
    }
    return this.fallbackDelete(key);
  }

  deleteSet(key) {
    if (isComposite(key)) {
      this.collapse();
    } else {
      const slot = keyOf(key);
      if (this.childKeys.has(slot) && this.scalars.has(slot)) {
        const child = this.scalars.get(slot);
        if (child === undefined) throw fail(`cannot delete the already deleted scalar node for key ${show(key)}`);
        if (equal(key, child)) {
          this.childKeys.set(slot, key);
          this.scalars.set(slot, undefined);
          return new EditTree(child);
        }
      }
    }
    return this.fallbackDelete(key);
  }

  // A set or object child that is only in the original value: recorded as deleted if the original holds it.
  fallbackDelete(key) {
    const value = find(this.value, [key]);
    if (value === undefined) throw fail(`cannot delete child key ${show(key)} that does not exist`);
    const slot = keyOf(key);
    this.childKeys.set(slot, key);
    if (isComposite(value)) this.composites.set(slot, undefined);
    else this.scalars.set(slot, undefined);
    return new EditTree(value);
  }

  /** The node at the end of `path` (an array of segments), unfolding the tree along it. */
  unfold(path, from = 0) {
    let node = this;
    for (let i = from; i < path.length; i++) {
      node = deref(node).unfoldStep(path[i]);
    }
    return node;
  }

  unfoldStep(key) {
    if (this.value === undefined) throw fail('nil value encountered where composite value was expected');
    const v = this.value;
    if (isObject(v)) return unfoldObject(this, key);
    if (isSet(v)) return unfoldSet(this, key);
    if (isArray(v)) return unfoldArray(this, key);
    throw fail(`expected composite type for path ${show(key)}, found value: ${show(v)} (type: ${goType(v)})`);
  }

  /** The value at the end of `path`. */
  renderAtPath(path) {
    return render(deref(this.unfold(path)));
  }

  /** Inserts `value` at `path`, the last segment being the key; replaces the whole value for an empty path. */
  insertAtPath(path, value) {
    if (value === undefined) throw fail('cannot insert nil value into EditTree');
    if (path.length === 0) {
      this.value = value;
      this.clearChildren();
      if (isArray(value)) {
        this.eliminated = new BitVector(value.length);
        this.insertions = new BitVector(value.length);
      }
      return this;
    }
    const dest = this.unfold(path.slice(0, -1));
    return deref(dest).insert(path[path.length - 1], value);
  }

  /** Deletes the node at `path`; the whole tree for an empty path. */
  deleteAtPath(path) {
    if (path.length === 0) {
      if (this.value === undefined) throw fail('deleted node encountered during delete operation');
      this.value = undefined;
      this.childKeys = NIL;
      this.scalars = NIL;
      this.composites = NIL;
      this.eliminated = null;
      this.insertions = null;
      return this;
    }
    const dest = this.unfold(path.slice(0, -1));
    return deref(dest).delete(path[path.length - 1]);
  }

  /** The tree's effective value. */
  render() {
    return render(this);
  }
}
