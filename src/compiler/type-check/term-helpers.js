// Small pure term helpers for L035-type-check: groundness, scalar keys and types, variable types,
// rule-set types, and checking contexts. None of these depends on the type computation in terms.js,
// so this file breaks no cycle.

import { isNumber, typeName } from '../../core/value.js';
import { ANY, freshVar, unionOf } from './ty.js';

/** Whether the term has no variable in a value position: a scalar, a data/input-rooted reference
 *  with ground segments, or a composite/call whose parts are all ground. A bare variable (or a
 *  composite holding one) is not ground. An object key that is not ground contributes a dynamic key
 *  of type `any` (OPA probes p31–p33: `{[k]: 1}` and `{k: 1}` fit an `{"a": number}` parameter
 *  whatever `k` is bound to, while a ground array key `{["a"]: 1}` does not). */
export function isGround(term) {
  if (term === null || typeof term !== 'object') return true;
  switch (term.kind) {
    case 'Scalar':
      return true;
    case 'Var':
      return false;
    case 'Ref': {
      if (term.head.kind === 'Var') {
        if (term.head.name !== 'data' && term.head.name !== 'input') return false;
      } else if (!isGround(term.head)) return false;
      return term.path.every(isGround);
    }
    case 'ArrayTerm':
      return term.items.every(isGround);
    case 'SetTerm':
      return term.items.every(isGround);
    case 'ObjectTerm':
      return term.entries.every(([k, v]) => isGround(k) && isGround(v));
    case 'Call': {
      if (term.fn.kind === 'Ref' && !term.fn.path.every(isGround)) return false;
      return term.args.every(isGround);
    }
    case 'Template':
      return term.parts.every((p) => typeof p === 'string' || isGround(p));
    default:
      return true;
  }
}

/** The canonical key for a scalar value: the value itself, except a Rego number, which is stored
 *  as a RegoNumber object and is read by numeric value — so `1` and `1.0` share the key 1, while
 *  the number 1 and the string "1" stay distinct (OPA probes p5/p7). */
export function scalarKey(value) {
  return isNumber(value) ? Number(value.text) : value;
}

/** The type of a scalar value. */
export function scalarType(value) {
  return { kind: typeName(value) };
}

/** The type of the variable `name` in `env`: the bound type, or a fresh type variable shared by this
 *  name from now on. */
export function varType(env, name) {
  if (env.has(name)) return env.get(name);
  const t = freshVar();
  env.set(name, t);
  return t;
}

/** The type of an object literal from its entries, with the key/value types supplied by the
 *  caller (`typeOf` for pure computation, `checkTerm` for reporting): a scalar key is a static
 *  field; a bare variable key contributes a dynamic key of the variable's type and marks the
 *  object open for ground references (OPA probes: `{x: 1}` with x a string admits `o.a` and
 *  `o[k]` but not `o[1]`); a bracket/computed key contributes a dynamic key of type `any` and
 *  admits no ground reference (fix E). */
export function objectType(entries, keyTypeOf, valTypeOf) {
  const fields = [];
  const dynKeys = [];
  const dynVals = [];
  let open = false;
  for (const [k, v] of entries) {
    const keyType = keyTypeOf(k);
    const valType = valTypeOf(v);
    if (k.kind === 'Scalar') fields.push({ key: scalarKey(k.value), value: valType });
    else if (k.kind === 'Var') {
      dynKeys.push(keyType);
      open = true;
      dynVals.push(valType);
    } else {
      dynKeys.push(isGround(k) ? keyType : ANY);
      dynVals.push(valType);
    }
  }
  return {
    kind: 'object',
    static: fields,
    dynamic: dynKeys.length > 0 ? { key: unionOf(dynKeys), value: unionOf(dynVals) } : null,
    ...(open ? { open: true } : {}),
  };
}

/** The type of a rule-set node from the inferred table, or `any` while it has none. */
export function ruleSetType(node, ctx) {
  return ctx.table.get(node)?.type ?? ANY;
}

/** A checking context: the resolved program, its rule tree, the inferred rule-type table, the
 *  collected errors, and the reporting mode (`silent` collects nothing). */
export function newCtx(program, table, mode = 'pass1') {
  return { program, tree: program.tree, table, errors: [], mode };
}
