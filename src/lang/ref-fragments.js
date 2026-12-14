// L018-ref-heads: the fragment algebra a ref rule set's document is merged from (DESIGN.md
// "Rules and documents"). A fragment is one of:
//
//   obj  a structural object (head segments, a package extent): open, merges key by key
//   pobj a partial-object rule set's document: open like obj, but never into a closed value
//   val  a closed value (a complete rule's value, a ref head's value)
//   set  an accumulating set (a contains rule's elements, a partial set's document)

import { CODES, RegoError, regoError } from '../core/errors.js';
import { equal, isObject, isSet, keyOf, objectOf, setOf } from '../core/value.js';

export const CONFLICT = 'object keys must be unique';

export function conflict() {
  return regoError(CODES.evalConflict, CONFLICT);
}

function isBuiltinEvalError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

// A builtin's failure inside a rule is not the rule's failure: not strict, the call is simply
// undefined and the contribution is skipped, with the error set aside; strict, it stops the query.
export function guarded(ctx, run) {
  try {
    run();
  } catch (err) {
    if (!isBuiltinEvalError(err)) throw err;
    ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
  }
}

export function newObj() {
  return { t: 'obj', kids: new Map() };
}

export function fragValue(frag) {
  if (frag.t === 'val') return frag.value;
  if (frag.t === 'set') return setOf([...frag.items.values()]);
  return objectOf([...frag.kids.values()].map(({ key, node }) => [key, fragValue(node)]));
}

export function mergeFrag(base, incoming) {
  if (base === undefined) return incoming;
  if (base.t === 'obj' || base.t === 'pobj') return mergeIntoObj(base, incoming);
  if (base.t === 'val') return mergeIntoVal(base, incoming);
  return mergeIntoSet(base, incoming);
}

function mergeIntoObj(base, incoming) {
  if (incoming.t === 'obj' || incoming.t === 'pobj') {
    for (const { key, node } of incoming.kids.values()) {
      const at = base.kids.get(keyOf(key));
      // The first spelling of a key stands (`1.0` then `1` stays `1.0`, as OPA keeps it).
      base.kids.set(keyOf(key), { key: at !== undefined ? at.key : key, node: mergeFrag(at?.node, node) });
    }
    return base;
  }
  if (incoming.t === 'val' && isObject(incoming.value)) {
    // An object value merges key by key into a structural object; the merged object is
    // then a closed value of its own, so nothing may descend into it afterwards.
    const merged = newObj();
    for (const { key, node } of base.kids.values()) merged.kids.set(keyOf(key), { key, node });
    for (const [key, value] of incoming.value.entries()) {
      const at = merged.kids.get(keyOf(key));
      merged.kids.set(keyOf(key), { key: at !== undefined ? at.key : key, node: mergeFrag(at?.node, { t: 'val', value }) });
    }
    return { t: 'val', value: fragValue(merged) };
  }
  throw conflict();
}

function mergeIntoVal(base, incoming) {
  if (incoming.t === 'val') {
    if (equal(base.value, incoming.value)) return base;
    throw conflict();
  }
  if (incoming.t === 'set') {
    if (isSet(base.value) && equal(base.value, fragValue(incoming))) return base;
    throw conflict();
  }
  throw conflict();
}

function mergeIntoSet(base, incoming) {
  if (incoming.t === 'set') {
    // A set keeps the first spelling of an element (`1.0` then `1` stays `1.0`).
    for (const [id, value] of incoming.items) if (!base.items.has(id)) base.items.set(id, value);
    return base;
  }
  if (incoming.t === 'val') {
    if (isSet(incoming.value) && equal(fragValue(base), incoming.value)) return base;
    throw conflict();
  }
  throw conflict();
}

// Inserts `leaf` (a val or set fragment) at `path` under the structural fragment `root`:
// intermediate keys must be structural objects, never a closed value or a set.
export function insertPath(root, path, leaf) {
  let at = root;
  for (let i = 0; i < path.length - 1; i += 1) {
    const id = keyOf(path[i]);
    let kid = at.kids.get(id);
    if (kid === undefined) {
      kid = { key: path[i], node: newObj() };
      at.kids.set(id, kid);
    } else if (kid.node.t !== 'obj' && kid.node.t !== 'pobj') {
      throw conflict();
    }
    at = kid.node;
  }
  const last = path[path.length - 1];
  const id = keyOf(last);
  const atKid = at.kids.get(id);
  at.kids.set(id, { key: atKid !== undefined ? atKid.key : last, node: mergeFrag(atKid?.node, leaf) });
}
