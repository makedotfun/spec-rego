// Term type inference (L035-type-check): the type of a term under a body's variable types,
// recording OPA's type errors as it goes. A call's arguments are checked against the
// declaration's types; a literal collection argument is checked element by element, as OPA's
// checker does (a set literal's elements against the declared element type, where a variable
// holding the same set unifies through its union element type). A ref's segments walk the
// type: a segment that cannot resolve records an undefined ref with the ref's full text.

import { isNumber, keyOf } from '../../core/value.js';
import { builtinType, checkCallArgs } from './args.js';
import { refText } from './text.js';
import { ANY, FUNCTION, NUMBER, STRING, deref, groundValue, placeholder, scalarTypeOf, tvar, unionOf, valueType } from './types.js';
import { journalMark, rollback, unify } from './unify.js';
import { objectKeyType, objectValueType } from './decl.js';

/** The variable type of `name` in `env`, created on first use. */
export function tvarOf(env, name) {
  if (!env.has(name)) env.set(name, tvar());
  return env.get(name);
}

/** The type of `term` under `env`, recording the type errors inside it. */
export function typeOf(term, env, cx) {
  switch (term.kind) {
    case 'Scalar':
      return scalarTypeOf(term.value);
    case 'Var':
      return tvarOf(env, term.name);
    case 'ArrayTerm': {
      const elems = term.items.map((t) => typeOf(t, env, cx));
      return { t: 'array', elems, of: unionOf(elems) };
    }
    case 'SetTerm':
      return { t: 'set', of: term.items.length === 0 ? placeholder() : unionOf(term.items.map((t) => typeOf(t, env, cx))) };
    case 'ObjectTerm':
      return objectType(term, env, cx);
    case 'Ref':
      return refType(term, env, cx);
    case 'Call':
      return callType(term, env, cx);
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') typeOf(part, env, cx);
      return STRING;
    case 'ArrayCompr':
    case 'SetCompr': {
      // A comprehension is checked in full even inside an every body.
      const wasCheckOnly = cx.checkOnly;
      cx.checkOnly = false;
      const child = new Map(env);
      cx.checkBody(term.body, child, cx.outerNames(env));
      const of = typeOf(term.term, child, cx);
      cx.checkOnly = wasCheckOnly;
      return term.kind === 'SetCompr' ? { t: 'set', of } : { t: 'array', elems: null, of };
    }
    case 'ObjectCompr': {
      const wasCheckOnly = cx.checkOnly;
      cx.checkOnly = false;
      const child = new Map(env);
      cx.checkBody(term.body, child, cx.outerNames(env));
      const out = {
        t: 'object', entries: null, dyn: true, optStatic: false,
        keyOfT: typeOf(term.key, child, cx), valOf: typeOf(term.value, child, cx),
      };
      cx.checkOnly = wasCheckOnly;
      return out;
    }
    default:
      return ANY;
  }
}

function objectType(term, env, cx) {
  const entries = new Map();
  const dynKeys = [];
  const dynVals = [];
  for (const [k, v] of term.entries) {
    const vt = typeOf(v, env, cx);
    const key = groundValue(k);
    if (key === undefined) {
      dynKeys.push(typeOf(k, env, cx));
      dynVals.push(vt);
    } else {
      entries.set(keyOf(key), { key, type: vt });
    }
  }
  const dyn = dynKeys.length > 0;
  return {
    t: 'object',
    entries,
    dyn,
    optStatic: false,
    keyOfT: dyn ? unionOf(dynKeys) : unionOf([...entries.values()].map((e) => scalarTypeOf(e.key))),
    valOf: dyn ? unionOf(dynVals) : unionOf([...entries.values()].map((e) => e.type)),
  };
}

function refType(term, env, cx) {
  const head = term.head;
  if (head.kind === 'Var' && head.name === 'input') {
    for (const seg of term.path) {
      if (seg.kind === 'Var') unify(tvarOf(env, seg.name), ANY);
      else typeOf(seg, env, cx);
    }
    return ANY;
  }
  if (head.kind === 'Var' && head.name === 'data') return dataRefType(term, env, cx);
  const base = head.kind === 'Var' ? tvarOf(env, head.name) : typeOf(head, env, cx);
  return walkSegs(base, term, 0, env, cx);
}

function dataRefType(term, env, cx) {
  let node = cx.tree;
  let i = 0;
  while (i < term.path.length && term.path[i].kind === 'Scalar') {
    const child = cx.childOf(node, term.path[i].value);
    if (child === undefined) break;
    node = child;
    i++;
  }
  if (i === term.path.length) return nodeValueType(node, term, cx);
  if (node.rules?.kind === 'function') return functionRef(term, i, env, cx);
  const base = node.rules ? cx.ruleSetType(node) : cx.extentType(node);
  return walkSegs(base, term, i, env, cx);
}

function nodeValueType(node, term, cx) {
  if (node === cx.tree) return ANY;
  if (node.rules?.kind === 'function') {
    cx.record(term, `function ${refText(term, cx)} used as reference, not called`);
    return FUNCTION;
  }
  return node.rules ? cx.ruleSetType(node) : cx.extentType(node);
}

function functionRef(term, from, env, cx) {
  cx.record(term, `function ${refText(term, cx)} used as reference, not called`);
  for (let i = from; i < term.path.length; i++) {
    if (term.path[i].kind !== 'Var') typeOf(term.path[i], env, cx);
  }
  return FUNCTION;
}

function walkSegs(base, term, i, env, cx) {
  let cur = base;
  let failed = false;
  for (; i < term.path.length; i++) {
    const seg = term.path[i];
    if (failed) {
      if (seg.kind !== 'Var') typeOf(seg, env, cx);
      continue;
    }
    const next = segType(cur, seg, term, env, cx);
    if (next === null) {
      const suffix = cx.refSuffix?.term === term ? cx.refSuffix.suffix : '';
      cx.record(term, `undefined ref: ${refText(term, cx)}${suffix}`);
      failed = true;
      cur = ANY;
    } else cur = next;
  }
  return cur;
}

function segType(base, seg, term, env, cx) {
  base = deref(base);
  if (base.t === 'any' || base.t === 'var') {
    // A variable segment on an any-typed base binds the variable to any, not to
    // whatever it is later unified with.
    if (seg.kind === 'Var') unify(tvarOf(env, seg.name), ANY);
    else typeOf(seg, env, cx);
    return ANY;
  }
  if (base.t === 'union') {
    const out = [];
    for (const member of base.of) {
      const mark = journalMark();
      const got = segType(member, seg, term, env, cx);
      if (got === null) rollback(mark);
      else out.push(got);
    }
    return out.length === 0 ? null : unionOf(out);
  }
  if (seg.kind === 'Var') return varSegType(base, seg, env);
  const segT = typeOf(seg, env, cx);
  const ground = groundValue(seg);
  if (base.t === 'array') return arraySegType(base, seg, segT, ground);
  if (base.t === 'object') return objectSegType(base, segT, ground);
  if (base.t === 'set') {
    // A ground segment on an empty set's placeholder element type never resolves.
    if (deref(base.of).t === 'var' && deref(base.of).placeholder) return null;
    return unify(segT, base.of) ? base.of : null;
  }
  return null;
}

function varSegType(base, seg, env) {
  const varT = tvarOf(env, seg.name);
  if (base.t === 'array') {
    if (base.elems !== null && base.elems.length === 0) return ANY;
    return unify(varT, NUMBER) ? base.of : null;
  }
  if (base.t === 'object') return unify(varT, objectKeyType(base)) ? objectValueType(base) : null;
  if (base.t === 'set') return unify(varT, base.of) ? base.of : null;
  return null;
}

function arraySegType(base, seg, segT, ground) {
  if (ground !== undefined) {
    if (!isNumber(ground)) return null;
    if (base.elems === null) return base.of;
    const idx = /^-?\d+$/.test(ground.text) ? Number(ground.text) : -1;
    return idx >= 0 && idx < base.elems.length ? base.elems[idx] : null;
  }
  return unify(segT, NUMBER) ? base.of : null;
}

function objectSegType(base, segT, ground) {
  if (ground !== undefined) {
    const entry = base.entries?.get(keyOf(ground));
    if (entry !== undefined) return entry.type;
    if (!base.dyn) return null;
    if (base.extentPkg) return unify(valueType(ground), STRING) ? base.valOf : null;
    if (base.extent) return base.valOf;
    return unify(valueType(ground), base.keyOfT) ? base.valOf : null;
  }
  return unify(segT, objectKeyType(base)) ? objectValueType(base) : null;
}

function callType(call, env, cx) {
  const target = call.target;
  if (target?.kind === 'builtin') return builtinType(call, target.name, env, cx);
  if (target?.kind === 'function') {
    const node = cx.nodeAt(cx.tree, target.path);
    const ft = node?.rules ? cx.functionType(node) : null;
    if (ft === null) {
      for (const a of call.args) typeOf(a, env, cx);
      return ANY;
    }
    return checkCallArgs(call, ft.args, ft.result, cx.refPathText(target.path), env, cx);
  }
  for (const a of call.args) typeOf(a, env, cx);
  return ANY;
}
