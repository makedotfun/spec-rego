// Checking a call's arguments against declared types (L035-type-check): a literal
// collection argument is checked element by element, as OPA's checker does (a set
// literal's elements against the declared element type, where a variable holding the
// same set unifies through its union element type); anything else unifies. A failed
// check records the call's invalid-argument error and the call's type is any.

import { ANY, BOOLEAN, deref, groundValue, placeholder, scalarTypeOf, unionOf } from './types.js';
import { declType, elemType, instantiate, keyType } from './decl.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { journalMark, rollback, unify } from './unify.js';
import { keyOf } from '../../core/value.js';

export function checkCallArgs(call, declArgs, result, name, env, cx) {
  const hasOut = call._stmt === true && call.args.length === declArgs.length + 1;
  const inputs = hasOut ? call.args.slice(0, declArgs.length) : call.args;
  let ok = inputs.length <= declArgs.length;
  inputs.forEach((arg, i) => {
    if (!checkArg(arg, declArgs[i], env, cx)) ok = false;
  });
  if (hasOut) {
    const mark = journalMark();
    if (!unify(cx.typeOf(call.args[declArgs.length], env, cx), result)) {
      rollback(mark);
      ok = false;
    }
  }
  if (!ok) {
    cx.record(call, `${name}: invalid argument(s)`);
    return ANY;
  }
  return result;
}

// Whether argument `arg` fits declared type `decl`: a literal collection is checked element
// by element (OPA's checker reads a set literal's elements against the element type, where
// the set's union element type alone would pass), anything else unifies.
function checkArg(arg, decl, env, cx) {
  decl = deref(decl);
  if (arg.kind === 'SetTerm') return checkSetArg(arg, decl, env, cx);
  if (arg.kind === 'ArrayTerm') return checkArrayArg(arg, decl, env, cx);
  if (arg.kind === 'ObjectTerm') return checkObjectArg(arg, decl, env, cx);
  const mark = journalMark();
  if (unify(cx.typeOf(arg, env, cx), decl)) return true;
  rollback(mark);
  return false;
}

function memberOfKind(decl, kind) {
  if (decl.t === kind) return [decl];
  if (decl.t === 'union') return decl.of.filter((m) => deref(m).t === kind);
  return [];
}

function checkSetArg(arg, decl, env, cx) {
  if (decl.t === 'any' || decl.t === 'var') {
    cx.typeOf(arg, env, cx);
    return true;
  }
  const candidates = memberOfKind(decl, 'set');
  if (candidates.length === 0) {
    cx.typeOf(arg, env, cx);
    return false;
  }
  return candidates.some((cand) => {
    const mark = journalMark();
    const ok = arg.items.every((item) => checkArg(item, cand.of, env, cx));
    if (!ok) rollback(mark);
    return ok;
  });
}

function checkArrayArg(arg, decl, env, cx) {
  if (decl.t === 'any' || decl.t === 'var') {
    cx.typeOf(arg, env, cx);
    return true;
  }
  const candidates = memberOfKind(decl, 'array');
  if (candidates.length === 0) {
    cx.typeOf(arg, env, cx);
    return false;
  }
  return candidates.some((cand) => {
    const mark = journalMark();
    let ok;
    if (cand.elems !== null) {
      ok = arg.items.length === cand.elems.length
        && arg.items.every((item, i) => checkArg(item, cand.elems[i], env, cx));
    } else {
      ok = arg.items.every((item) => checkArg(item, cand.of, env, cx));
    }
    if (!ok) rollback(mark);
    return ok;
  });
}

function checkObjectArg(arg, decl, env, cx) {
  if (decl.t === 'any' || decl.t === 'var') {
    cx.typeOf(arg, env, cx);
    return true;
  }
  const candidates = memberOfKind(decl, 'object');
  if (candidates.length === 0) {
    cx.typeOf(arg, env, cx);
    return false;
  }
  return candidates.some((cand) => {
    const mark = journalMark();
    const ok = objectArgFits(arg, cand, env, cx);
    if (!ok) rollback(mark);
    return ok;
  });
}

function objectArgFits(arg, decl, env, cx) {
  const seen = new Set();
  const dynVals = [];
  for (const [k, v] of arg.entries) {
    const key = groundValue(k);
    if (key === undefined) {
      if (!dynEntryFits(k, v, decl, env, cx)) return false;
      dynVals.push(cx.typeOf(v, env, cx));
      continue;
    }
    seen.add(keyOf(key));
    if (!groundEntryFits(key, v, decl, env, cx)) return false;
  }
  if (!decl.dyn && !decl.optStatic) {
    for (const k of decl.entries?.keys() ?? []) if (!seen.has(k)) return false;
  }
  // A declared field the literal does not name may still arrive through a dynamic key, so
  // it must unify with the dynamic values' type.
  if (dynVals.length > 0 && decl.entries !== null) {
    const dynValT = unionOf(dynVals);
    for (const [key, field] of decl.entries) {
      if (!seen.has(key) && !unify(field.type, dynValT)) return false;
    }
  }
  return true;
}

function dynEntryFits(k, v, decl, env, cx) {
  if (!decl.dyn) return false;
  const mark = journalMark();
  const ok = unify(cx.typeOf(k, env, cx), decl.keyOfT) && checkArg(v, decl.valOf, env, cx);
  if (!ok) rollback(mark);
  return ok;
}

function groundEntryFits(key, v, decl, env, cx) {
  const field = decl.entries?.get(keyOf(key));
  if (field !== undefined) return checkArg(v, field.type, env, cx);
  if (!decl.dyn) return false;
  const mark = journalMark();
  const ok = unify(scalarTypeOf(key), decl.keyOfT) && checkArg(v, decl.valOf, env, cx);
  if (!ok) rollback(mark);
  return ok;
}

/** A fresh copy of a rule type for one use. */
export function freshType(t) {
  return instantiate(t);
}


export function builtinType(call, name, env, cx) {
  if (name === 'set' && call.args.length === 0) return { t: 'set', of: placeholder() };
  if (name === 'eq') return eqType(call, env, cx);
  if (name === 'assign') return assignType(call, env, cx);
  if (name === 'internal.member_2' || name === 'internal.member_3') return memberType(call, name, env, cx);
  if (name === 'equal') {
    // A statement equal in the modules unifies with binding and match-errors on
    // disjoint types; a nested equal, and every equal in the query, only checks.
    const binding = call._stmt === true && !cx.inQuery && !cx.checkOnly;
    const mark = journalMark();
    const ok = call.args.length >= 2 && unify(cx.typeOf(call.args[0], env, cx), cx.typeOf(call.args[1], env, cx));
    if (!binding) rollback(mark);
    if (call.args.length >= 2 && !ok && binding) cx.record(call, 'match error');
    if (call.args.length === 3) {
      const outMark = journalMark();
      if (!unify(cx.typeOf(call.args[2], env, cx), BOOLEAN)) {
        rollback(outMark);
        cx.record(call, 'equal: invalid argument(s)');
        return ANY;
      }
    }
    return BOOLEAN;
  }
  const entry = catalogueEntry(name);
  if (entry === undefined) return ANY;
  const declArgs = entry.decl.args.map(declType);
  return checkCallArgs(call, declArgs, declType(entry.decl.result), name, env, cx);
}

function eqType(call, env, cx) {
  if (call.args.length > 2) {
    cx.record(call, 'eq: too many arguments');
    return BOOLEAN;
  }
  if (call.args.length !== 2) return BOOLEAN;
  const left = cx.typeOf(call.args[0], env, cx);
  const right = cx.typeOf(call.args[1], env, cx);
  const mark = journalMark();
  if (!unify(left, right)) {
    rollback(mark);
    cx.record(call, 'match error');
  }
  return BOOLEAN;
}

function assignType(call, env, cx) {
  if (call.args.length === 3) {
    // The output form: a plain call of the declaration, binding nothing.
    cx.typeOf(call.args[0], env, cx);
    cx.typeOf(call.args[1], env, cx);
    if (!unify(cx.typeOf(call.args[2], env, cx), BOOLEAN)) {
      cx.record(call, 'assign: invalid argument(s)');
      return ANY;
    }
    return BOOLEAN;
  }
  if (call.args.length !== 2) return BOOLEAN;
  const rhs = cx.typeOf(call.args[1], env, cx);
  const lhs = call.args[0];
  const mark = journalMark();
  if (!unify(cx.typeOf(lhs, env, cx), rhs)) {
    rollback(mark);
    cx.record(call, 'match error');
  }
  return BOOLEAN;
}

// OPA's member check forgives a mismatch against an empty set's placeholder element
// type itself, but not against a union that merely contains one.
function placeholderLeniency(t) {
  const base = deref(t);
  if (base.t === 'var') return base.placeholder === true;
  if (base.t === 'set') {
    const of = deref(base.of);
    return of.t === 'var' && of.placeholder === true;
  }
  return false;
}

function memberType(call, name, env, cx) {
  const arity = name === 'internal.member_3' ? 3 : 2;
  if (call.args.length !== arity && call.args.length !== arity + 1) return BOOLEAN;
  if (call.args.length === arity + 1 && call._stmt !== true) return BOOLEAN;
  const xs = cx.typeOf(call.args[arity - 1], env, cx);
  const mark = journalMark();
  const elemT = cx.typeOf(call.args[arity - 2], env, cx);
  const domElem = elemType(xs);
  const elemPh = placeholderLeniency(elemT) || placeholderLeniency(domElem);
  let ok = unify(elemT, domElem) || elemPh;
  if (ok && arity === 3) {
    const keyT = cx.typeOf(call.args[0], env, cx);
    const domKey = keyType(xs);
    const keyPh = placeholderLeniency(keyT) || placeholderLeniency(domKey);
    ok = unify(keyT, domKey) || keyPh;
  }
  if (!ok) {
    rollback(mark);
    cx.record(call, 'match error');
    return BOOLEAN;
  }
  if (call.args.length === arity + 1 && !unify(cx.typeOf(call.args[arity], env, cx), BOOLEAN)) {
    cx.record(call, `${name}: invalid argument(s)`);
  }
  return BOOLEAN;
}
