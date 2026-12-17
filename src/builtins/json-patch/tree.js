// The edit tree of json.patch: a document held as its base value plus the edits made to it, rendered at the end.
// Ported from OPA v1.23.0 internal/edittree/edittree.go and its bitvector package (the bit vectors here are plain
// arrays of 0 and 1: only Length, Element, Set, Append, Insert and Delete are ever used); Open Policy Agent is
// copyright The OPA Authors, Apache License 2.0 (NOTICE.md).
//
// An object or set node records edits by key: `keys` maps a key's id (core/value.js keyOf) to the key, `scalars`
// and `composites` map it to the new scalar value or child node, undefined marking a deleted key. An array node
// keeps two bit vectors: `insertions` has one bit per current slot (0 an original element, 1 a value in the child
// maps), `eliminated` one bit per original element (1 when dropped). A scalar node has no children.

import { textOf } from '../../core/text.js';
import { equal, isArray, isBoolean, isNumber, isObject, isSet, isString, keyOf } from '../../core/value.js';
import { findOne, indexTerm, singleRefText, toIndex } from './paths.js';
import { renderNode } from './render.js';

const composite = (v) => isArray(v) || isObject(v) || isSet(v);
const zeros = (n) => new Array(n).fill(0);
const idOf = (v) => keyOf(v);

/** Go's %T of a scalar value, as the edit tree's errors print it. */
function goType(v) {
  if (v === null) return 'ast.Null';
  if (isBoolean(v)) return 'ast.Boolean';
  if (isString(v)) return 'ast.String';
  if (isNumber(v)) return 'ast.Number';
  return 'ast.Term';
}

/** The error of an insert or delete on a node whose value is a scalar. */
function scalarNodeError(value) {
  return new Error(`expected composite type, found value: ${textOf(value)} (type: ${goType(value)})`);
}

/** The inserted child slots at or after `from`: those a shift at the slot before them moves. */
function shiftedSlots(tree, from) {
  const scalarFrom = [];
  const compositeFrom = [];
  for (let i = from; i < tree.insertions.length; i += 1) {
    if (tree.insertions[i] !== 1) continue;
    if (tree.scalars.has(i)) scalarFrom.push(i);
    else if (tree.composites.has(i)) compositeFrom.push(i);
    else throw new Error(`invalid index ${i} during Insert operation`);
  }
  return { scalarFrom, compositeFrom };
}

/** A moved array child: entry `from` goes to `from + step`. */
function moveEntries(map, fromList, step) {
  for (const from of fromList) {
    const moved = map.get(from);
    map.delete(from);
    map.set(from + step, moved);
  }
}

export class EditTree {
  constructor(value) {
    this.value = value;
    this.keys = new Map();
    this.scalars = new Map();
    this.composites = new Map();
    this.eliminated = isArray(value) ? zeros(value.length) : null;
    this.insertions = isArray(value) ? zeros(value.length) : null;
  }

  /** Replaces this node's value with `value`, dropping every child edit. */
  reset(value) {
    this.value = value;
    this.keys.clear();
    this.scalars.clear();
    this.composites.clear();
    this.eliminated = isArray(value) ? zeros(value.length) : null;
    this.insertions = isArray(value) ? zeros(value.length) : null;
  }

  /** A set node collapses before an edit to a composite key (its keys are its values). */
  collapse() {
    this.reset(this.render());
  }

  setChild(id, key, value) {
    this.deleteChildValue(id);
    this.keys.set(id, key);
    const child = new EditTree(value);
    if (composite(value)) this.composites.set(id, child);
    else this.scalars.set(id, value);
    return child;
  }

  deleteChildValue(id) {
    this.scalars.delete(id);
    this.composites.delete(id);
  }

  /** Insert creates the child under `key`, replacing any value or delete mark there, and answers its node. */
  insert(key, value) {
    if (this.value === undefined) throw new Error('deleted node encountered during insert operation');
    if (isObject(this.value)) return this.setChild(idOf(key), key, value);
    if (isSet(this.value)) {
      if (!equal(key, value)) throw new Error(`set key ${textOf(key)} does not equal value to be inserted ${textOf(value)}`);
      if (composite(key)) this.collapse();
      return this.setChild(idOf(key), key, value);
    }
    if (isArray(this.value)) {
      const idx = toIndex(this.insertions.length, key);
      if (idx < 0 || idx > this.insertions.length) throw new Error('index for array insertion out of bounds');
      return this.insertArray(idx, value);
    }
    throw scalarNodeError(this.value);
  }

  insertArray(idx, value) {
    const { scalarFrom, compositeFrom } = shiftedSlots(this, idx);
    moveEntries(this.scalars, scalarFrom.reverse(), 1);
    moveEntries(this.composites, compositeFrom.reverse(), 1);
    if (idx === this.insertions.length) this.insertions.push(1);
    else this.insertions.splice(idx, 0, 1);
    const child = new EditTree(value);
    if (composite(value)) this.composites.set(idx, child);
    else this.scalars.set(idx, value);
    return child;
  }

  /** Delete removes the child under `key`, or marks an original value dropped, and answers its node. */
  delete(key) {
    if (this.value === undefined) throw new Error('deleted node encountered during delete operation');
    if (isObject(this.value)) return this.deleteInObject(key);
    if (isSet(this.value)) return this.deleteInSet(key);
    if (isArray(this.value)) return this.deleteInArray(key);
    throw scalarNodeError(this.value);
  }

  deleteInObject(key) {
    const child = editedChild(this, key, 'delete');
    if (child !== null) {
      const id = idOf(key);
      this.keys.set(id, key);
      if (child.scalar !== undefined) {
        this.scalars.set(id, undefined);
        return new EditTree(child.scalar);
      }
      this.composites.set(id, undefined);
      return child.composite;
    }
    return this.fallbackDelete(key);
  }

  deleteInSet(key) {
    if (composite(key)) this.collapse();
    else {
      const id = idOf(key);
      if (this.keys.has(id) && this.scalars.has(id)) {
        const child = this.scalars.get(id);
        if (child === undefined) throw new Error(`cannot delete the already deleted scalar node for key ${textOf(key)}`);
        if (equal(key, child)) {
          this.keys.set(id, key);
          this.scalars.set(id, undefined);
          return new EditTree(child);
        }
      }
    }
    return this.fallbackDelete(key);
  }

  deleteInArray(key) {
    const idx = toIndex(this.insertions.length, key);
    if (idx < 0 || idx > this.insertions.length - 1) throw new Error('index for array delete out of bounds');
    const deletedChild = this.composites.get(idx);
    const { scalarFrom, compositeFrom } = shiftedSlots(this, idx + 1);
    this.deleteChildValue(idx);
    moveEntries(this.scalars, scalarFrom, -1);
    moveEntries(this.composites, compositeFrom, -1);
    if (this.insertions[idx] === 0) this.eliminate(idx);
    this.insertions.splice(idx, 1);
    return deletedChild;
  }

  /** A delete of an original array element marks the matching bit of `eliminated`. */
  eliminate(idx) {
    let zeroes = 1;
    for (let i = 0; i < idx; i += 1) if (this.insertions[i] === 0) zeroes += 1;
    let seen = 0;
    for (let i = 0; i < this.eliminated.length; i += 1) {
      if (this.eliminated[i] !== 0) continue;
      seen += 1;
      if (seen === zeroes) {
        this.eliminated[i] = 1;
        return;
      }
    }
    throw new Error(`could not successfully eliminate index ${idx} from array`);
  }

  /** fallbackDelete: a key the edit maps do not hold yet, looked up in the original value. */
  fallbackDelete(key) {
    const value = findOne(this.value, key);

    if (value === undefined) throw new Error(`cannot delete child key ${textOf(key)} that does not exist`);
    const id = idOf(key);
    this.keys.set(id, key);
    if (composite(value)) this.composites.set(id, undefined);
    else this.scalars.set(id, undefined);
    return new EditTree(value);
  }

  /** Unfold walks to the node `path` names, materialising original values along the way. */
  unfold(path) {
    if (path.length === 0) return this;
    if (this.value === undefined) throw new Error('nil value encountered where composite value was expected');
    const key = path[0];
    if (isObject(this.value)) return this.unfoldObject(path, key);
    if (isSet(this.value)) return this.unfoldSet(path, key);
    if (isArray(this.value)) return this.unfoldArray(path, key);
    throw new Error(`expected composite type for path ${textOf(key)}, found value: ${textOf(this.value)} (type: ${goType(this.value)})`);
  }

  unfoldObject(path, key) {
    const child = editedChild(this, key, 'unfold');
    if (child !== null) return nodeOf(child).unfold(path.slice(1));
    const found = this.value.get(key);
    if (found === undefined) throw new Error(`path ${textOf(key)} does not exist in object term ${textOf(this.value)}`);
    return this.insert(key, found).unfold(path.slice(1));
  }

  unfoldSet(path, key) {
    if (composite(key)) this.collapse();
    else {
      const id = idOf(key);
      if (this.keys.has(id) && this.scalars.has(id)) {
        const term = this.scalars.get(id);
        if (term === undefined) throw new Error(`cannot unfold the already deleted scalar node for key ${textOf(key)}`);
        return new EditTree(term).unfold(path.slice(1));
      }
    }
    if (this.value.has(key)) return this.insert(key, key).unfold(path.slice(1));
    throw new Error(`path ${singleRefText(key)} does not exist in set term ${textOf(this.value)}`);
  }

  unfoldArray(path, key) {
    const idx = toIndex(this.insertions.length, key);
    if (this.scalars.has(idx)) return new EditTree(this.scalars.get(idx)).unfold(path.slice(1));
    if (this.composites.has(idx)) return this.composites.get(idx).unfold(path.slice(1));
    if (idx >= 0 && idx < this.value.length) {
      const found = this.value[idx];
      this.delete(indexTerm(idx));
      return this.insert(indexTerm(idx), found).unfold(path.slice(1));
    }
    throw new Error(`path ${textOf(indexTerm(idx))} does not exist in array term ${textOf(this.value)}`);
  }

  insertAtPath(path, value) {
    if (path.length === 0) {
      this.reset(value);
      return this;
    }
    return this.unfold(path.slice(0, -1)).insert(path[path.length - 1], value);
  }

  deleteAtPath(path) {
    if (path.length === 0) {
      if (this.value === undefined) throw new Error('deleted node encountered during delete operation');
      this.reset(undefined);
      return this;
    }
    return this.unfold(path.slice(0, -1)).delete(path[path.length - 1]);
  }

  renderAtPath(path) {
    return this.unfold(path).render();
  }

  /** Render folds every edit into a value. */
  render() {
    return renderNode(this);
  }
}

/** The edited child of an object key: {scalar} or {composite}, null when no edit; a delete mark throws. */
function editedChild(tree, key, verb) {
  const id = idOf(key);
  if (!tree.keys.has(id)) return null;
  if (tree.scalars.has(id)) {
    const term = tree.scalars.get(id);
    if (term === undefined) throw new Error(`cannot ${verb} the already deleted scalar node for key ${textOf(key)}`);
    return { scalar: term };
  }
  if (tree.composites.has(id)) {
    const node = tree.composites.get(id);
    if (node === undefined) throw new Error(`cannot ${verb} the already deleted composite node for key ${textOf(key)}`);
    return { composite: node };
  }
  throw new Error('a key is in the edit map with no value');
}

function nodeOf(child) {
  return child.scalar !== undefined ? new EditTree(child.scalar) : child.composite;
}

