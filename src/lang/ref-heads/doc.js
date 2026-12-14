// The document a rule tree node contributes, with the provenance OPA's merging
// distinguishes (L018-ref-heads): a whole value a rule gives outright, a partial
// object built key by key (an object or ref rule's structure, a package extent),
// or a partial set built element by element. Merging is insertion in order: a
// later document is inserted into the one already there, and the pair of kinds
// decides whether they combine, must agree exactly, or conflict.

import { CODES, regoError } from '../../core/errors.js';
import { equal, isSet, keyOf, objectOf, setOf } from '../../core/value.js';

export const wholeDoc = (value, fromDefault = false) => ({ type: 'whole', value, fromDefault });
export const objectDoc = () => ({ type: 'object', entries: new Map() });
export const setDoc = (values = []) => ({ type: 'set', values: new Map(values.map((v) => [keyOf(v), v])) });

const conflict = () => regoError(CODES.evalConflict, 'object keys must be unique');

/** The plain Rego value of a document. */
export function plainOf(doc) {
  if (doc.type === 'whole') return doc.value;
  if (doc.type === 'set') return setOf(doc.values.values());
  return objectOf([...doc.entries.values()].map(([key, child]) => [key, plainOf(child)]));
}

/** Whether a document contributes nothing a partial parent keeps: an empty partial, or a default's value. */
export function isPrunable(doc) {
  if (doc === undefined) return true;
  if (doc.type === 'whole') return doc.fromDefault;
  return doc.type === 'object' ? doc.entries.size === 0 : doc.values.size === 0;
}

function mergeObjectInto(existing, inserted) {
  for (const [id, [key, child]] of inserted.entries) {
    const known = existing.entries.get(id);
    if (known === undefined) existing.entries.set(id, [key, child]);
    else existing.entries.set(id, [known[0], mergeDoc(known[1], child)]);
  }
  return existing;
}

function mergeWholeInto(existing, inserted) {
  if (existing.type === 'whole') {
    if (!equal(existing.value, inserted.value)) throw conflict();
    return existing;
  }
  if (!equal(plainOf(existing), inserted.value)) throw conflict();
  return existing;
}

function mergeSetInto(existing, inserted) {
  if (existing.type === 'set') {
    for (const [id, value] of inserted.values) {
      if (!existing.values.has(id)) existing.values.set(id, value);
    }
    return existing;
  }
  if (existing.type === 'whole' && isSet(existing.value)) {
    return wholeDoc(setOf([...existing.value.values(), ...inserted.values.values()]));
  }
  throw conflict();
}

/**
 * The document `existing` with `inserted` inserted into it, in OPA's order of
 * building a virtual document: partial objects combine key by key, partial
 * sets union (into a whole set too), a whole value inserted over a partial
 * document or another whole must agree with it exactly, and a partial object
 * inserted over a whole value or a set conflicts however well it would fit.
 * An empty partial object inserted anywhere changes nothing.
 */
export function mergeDoc(existing, inserted) {
  if (inserted === undefined) return existing;
  if (existing === undefined) return inserted;
  if (inserted.type === 'object' && inserted.entries.size === 0) return existing;
  if (inserted.type === 'object') {
    if (existing.type !== 'object') throw conflict();
    return mergeObjectInto(existing, inserted);
  }
  if (inserted.type === 'whole') return mergeWholeInto(existing, inserted);
  return mergeSetInto(existing, inserted);
}

/** The partial-object document holding `leaf` at the key path `path`. */
export function docAtPath(path, leaf) {
  let doc = leaf;
  for (let i = path.length - 1; i >= 0; i -= 1) {
    const parent = objectDoc();
    parent.entries.set(keyOf(path[i]), [path[i], doc]);
    doc = parent;
  }
  return doc;
}
