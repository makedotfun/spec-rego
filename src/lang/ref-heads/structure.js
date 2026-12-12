// The nested structure a general ref head builds (DESIGN.md "Rules and documents"): a tree of
// partial objects (the segments of a head, the documents under a rule-tree node), partial sets
// (a `contains` leaf, a set rule under the node) and whole values (a head's value, a complete
// rule under the node). Two contributions at one place merge when they can both be true of the
// one document there: partial objects key by key, partial sets by union, whole values when they
// are equal. Anything else -- two different whole values, a whole value against a partial
// structure that would add to it or carve into it, an object against a set -- is OPA's
// eval_conflict_error, `object keys must be unique`, as for a partial object rule.

import { CODES, regoError } from '../../core/errors.js';
import { equal, keyOf, objectOf, setOf } from '../../core/value.js';

const conflict = () => {
  throw regoError(CODES.evalConflict, 'object keys must be unique');
};

/** A whole value: a head's value, or a complete rule's document. It admits no addition. */
export const whole = (value) => ({ form: 'whole', value });

/** A partial set of `values`: a `contains` leaf's elements, or a set rule's document. */
export const partialSet = (values) => ({
  form: 'set',
  elements: new Map(values.map((value) => [keyOf(value), value])),
});

/** A partial object whose entries are whole values: an object rule's document. */
export const partialObject = (value) => ({
  form: 'object',
  entries: new Map(value.entries().map(([key, entry]) => [keyOf(key), [key, whole(entry)]])),
});

/** An empty partial object: the extent of a node whose documents are all undefined. */
export const emptyObject = () => ({ form: 'object', entries: new Map() });

function mergeSets(a, b) {
  const elements = new Map(a.elements);
  for (const [id, value] of b.elements) if (!elements.has(id)) elements.set(id, value);
  return { form: 'set', elements };
}

function mergeObjects(a, b) {
  const entries = new Map(a.entries);
  for (const [id, [key, node]] of b.entries) {
    const known = entries.get(id);
    entries.set(id, known === undefined ? [key, node] : [known[0], merge(known[1], node)]);
  }
  return { form: 'object', entries };
}

/** The structure of `a` and `b` together at one place, either of which may be null (nothing). */
export function merge(a, b) {
  if (a === null) return b;
  if (b === null) return a;
  if (a.form === 'whole' || b.form === 'whole') {
    if (a.form === 'whole' && b.form === 'whole' && equal(a.value, b.value)) return a;
    return conflict();
  }
  if (a.form !== b.form) return conflict();
  return a.form === 'set' ? mergeSets(a, b) : mergeObjects(a, b);
}

/** `root` with `leaf` put at the end of `path`, a list of segment values, merged with what is there. */
export function insert(root, path, leaf) {
  let node = leaf;
  for (let i = path.length - 1; i >= 0; i -= 1) {
    node = { form: 'object', entries: new Map([[keyOf(path[i]), [path[i], node]]]) };
  }
  return merge(root, node);
}

/** The Rego value a structure stands for. */
export function materialize(node) {
  if (node.form === 'whole') return node.value;
  if (node.form === 'set') return setOf(node.elements.values());
  return objectOf([...node.entries.values()].map(([key, entry]) => [key, materialize(entry)]));
}
