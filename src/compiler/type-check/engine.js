// The type checker engine (L035-type-check): term inference and ref resolution. The checking context `ctx`
// carries the program, the rule tree, the rule and function types from the fixpoint, and the error list;
// `ctx.checkBody` is filled in by body.js (comprehension bodies) and `ctx.checkCall` by calls.js (a call's
// arguments), so this file imports neither. `ctx.topLevel` is set by body.js for an Expr literal's term only,
// the one place an output argument is allowed.

import { CODES } from '../../core/errors.js';
import { decimalOf } from '../../core/number.js';
import { nodeAt } from '../../core/rule-tree.js';
import { refPathText } from '../../core/text.js';
import { isNumber, isString } from '../../core/value.js';
import { ANY, BOOL_T, NULL_T, NUM_T, STR_T, unionOf, unify } from './unify.js';
import { refTextOf } from './reftext.js';

/** A fresh checking context over `program`, with rule and function types from the fixpoint. */
export function makeCtx(program, ruleTypes, funcTypes) {
  return { program, tree: program.tree, ruleTypes, funcTypes, errors: [], pending: [], checkBody: null, checkCall: null, topLevel: false, inQuery: false };
}

/** The type of a scalar value. */
function scalarType(v) {
  if (v === null) return NULL_T;
  if (typeof v === 'boolean') return BOOL_T;
  if (isNumber(v)) return NUM_T;
  if (isString(v)) return STR_T;
  return ANY;
}

/** Record an "undefined ref" error against `refText`, deferred until the enclosing literal clears. */
function deferUndefinedRef(ctx, refText) {
  ctx.pending.push({ code: CODES.type, message: `undefined ref: ${refText}` });
}

/** Flush the deferred "undefined ref" errors into `ctx.errors` when nothing newer failed. */
export function flushPending(ctx, before) {
  if (ctx.errors.length === before) ctx.errors.push(...ctx.pending);
  ctx.pending = [];
}

/** The integer value of the RegoNumber `n` as a BigInt, or null when it is not an integer. */
function indexValue(n) {
  const d = decimalOf(n);
  if (d.sign === 0) return 0n;
  if (d.exp < BigInt(d.digits.length)) return null;
  if (d.exp > 20n) return 2n ** 62n;
  const mag = BigInt(d.digits) * 10n ** (d.exp - BigInt(d.digits.length));
  return d.sign < 0 ? -mag : mag;
}

/** Index an array type `t` by a ground value `v` or a var/complex segment of type `segType`. */
function indexArray(t, v, segType, ctx, refText) {
  if (v !== undefined) {
    if (!isNumber(v)) {
      deferUndefinedRef(ctx, refText);
      return ANY;
    }
    const idx = indexValue(v);
    if (idx === null || idx < 0n) {
      deferUndefinedRef(ctx, refText);
      return ANY;
    }
    if (t.static !== null) {
      if (idx >= BigInt(t.static.length)) {
        deferUndefinedRef(ctx, refText);
        return ANY;
      }
      return t.static[Number(idx)];
    }
    return t.dynamic;
  }
  if (segType !== null && unify(segType, NUM_T) === null) {
    deferUndefinedRef(ctx, refText);
    return ANY;
  }
  if (t.static !== null) return unionOf(t.static);
  return t.dynamic;
}

/** Index a set type `t` by a segment of type `segType`: the element type, when it matches. */
function indexSet(t, segType, ctx, refText) {
  if (segType !== null && unify(segType, t.of) === null) {
    deferUndefinedRef(ctx, refText);
    return ANY;
  }
  return t.of;
}

/** Index an object type `t` by a ground value `v` or a var/complex segment of type `segType`. */
function indexObject(t, v, segType, ctx, refText) {
  if (v !== undefined) {
    if (isString(v)) {
      if (t.static !== null) {
        const field = t.static.find((f) => f.key === v);
        if (field !== undefined) return field.value;
      }
      if (t.dynamic !== null && unify(STR_T, t.dynamic.key) !== null) return t.dynamic.value;
    } else if (t.dynamic !== null && unify(scalarType(v), t.dynamic.key) !== null) {
      return t.dynamic.value;
    }
    deferUndefinedRef(ctx, refText);
    return ANY;
  }
  if (segType !== null) {
    if (t.dynamic !== null) {
      if (unify(segType, t.dynamic.key) === null) {
        deferUndefinedRef(ctx, refText);
        return ANY;
      }
    } else if (unify(segType, STR_T) === null) {
      deferUndefinedRef(ctx, refText);
      return ANY;
    }
    const values = (t.static ?? []).map((f) => f.value);
    if (t.dynamic !== null) values.push(t.dynamic.value);
    return values.length === 0 ? ANY : unionOf(values);
  }
  return ANY;
}

/** Index the type `t` by a segment whose value is `v` (ground) or whose type is `segType` (var/complex). */
function indexType(t, v, segType, ctx, refText) {
  if (t === null || t.kind === 'any') return ANY;
  if (t.kind === 'array') return indexArray(t, v, segType, ctx, refText);
  if (t.kind === 'set') return indexSet(t, segType, ctx, refText);
  if (t.kind === 'object') return indexObject(t, v, segType, ctx, refText);
  deferUndefinedRef(ctx, refText);
  return ANY;
}

/** The type of the ref `ref` in `env`, walking the rule tree for ground `data.*` prefixes. A ref whose
 * head is not a var (a literal container, a call result) is indexed from the head term's own type: OPA
 * reports an undefined ref for `[1, 2][5]` or `count([1, 2])[0]`, so the checker must too. */
export function inferRef(ref, env, ctx) {
  const text = refTextOf(ref);
  let type = ANY;
  let onTree = ref.head.kind === 'Var' && ref.head.name === 'data';
  let path = [];
  if (ref.head.kind === 'Var' && ref.head.name !== 'data' && ref.head.name !== 'input') {
    type = env.get(ref.head.name) ?? ANY;
  } else if (ref.head.kind !== 'Var') {
    type = inferTerm(ref.head, env, ctx);
  }
  for (const seg of ref.path) {
    const segType = inferTerm(seg, env, ctx);
    const ground = seg.kind === 'Scalar' ? seg.value : undefined;
    if (onTree && ground !== undefined) {
      path = [...path, ground];
      const node = nodeAt(ctx.tree, path);
      if (node !== undefined && node.rules !== null) {
        const key = refPathText(path);
        if (node.rules.kind === 'function') {
          ctx.errors.push({ code: CODES.type, message: `function ${key} used as reference, not called` });
          return ANY;
        }
        type = ctx.ruleTypes.get(key) ?? ANY;
        continue;
      }
      type = indexType(type, ground, segType, ctx, text);
      continue;
    }
    onTree = false;
    type = indexType(type, ground, segType, ctx, text);
  }
  return type;
}

/** The type of an object literal: static fields for literal string keys, a dynamic part otherwise. */
function inferObjectTerm(term, env, ctx) {
  const stat = [];
  let dyn = null;
  for (const [k, v] of term.entries) {
    const vt = inferTerm(v, env, ctx);
    if (k.kind === 'Scalar' && typeof k.value === 'string') stat.push({ key: k.value, value: vt });
    else {
      const kt = inferTerm(k, env, ctx);
      dyn = dyn === null ? { key: kt, value: vt } : { key: unionOf([dyn.key, kt]), value: unionOf([dyn.value, vt]) };
    }
  }
  return { kind: 'object', static: stat.length === 0 && dyn !== null ? null : stat, dynamic: dyn };
}

/** The env for a comprehension body: a copy of `env` with the body checked in it. */
function comprEnv(term, env, ctx) {
  const cenv = new Map(env);
  if (ctx.checkBody !== null) ctx.checkBody(term.body, cenv, ctx);
  return cenv;
}

/** The type of the term `term` in `env`, checking nested calls and refs for errors. */
export function inferTerm(term, env, ctx) {
  const top = ctx.topLevel === true;
  ctx.topLevel = false;
  switch (term.kind) {
    case 'Scalar':
      return scalarType(term.value);
    case 'Var':
      return env.get(term.name) ?? ANY;
    case 'Ref':
      return inferRef(term, env, ctx);
    case 'Call':
      return ctx.checkCall === null ? ANY : ctx.checkCall(term, env, ctx, top);
    case 'ArrayTerm':
      return { kind: 'array', static: term.items.map((it) => inferTerm(it, env, ctx)), dynamic: null };
    case 'SetTerm':
      return { kind: 'set', of: term.items.length === 0 ? ANY : unionOf(term.items.map((it) => inferTerm(it, env, ctx))) };
    case 'ObjectTerm':
      return inferObjectTerm(term, env, ctx);
    case 'ArrayCompr': {
      const cenv = comprEnv(term, env, ctx);
      return { kind: 'array', static: null, dynamic: inferTerm(term.term, cenv, ctx) };
    }
    case 'SetCompr': {
      const cenv = comprEnv(term, env, ctx);
      return { kind: 'set', of: inferTerm(term.term, cenv, ctx) };
    }
    case 'ObjectCompr': {
      const cenv = comprEnv(term, env, ctx);
      const kt = inferTerm(term.key, cenv, ctx);
      const vt = inferTerm(term.value, cenv, ctx);
      return { kind: 'object', static: null, dynamic: { key: kt, value: vt } };
    }
    case 'Template': {
      for (const p of term.parts) if (p.kind !== 'Scalar') inferTerm(p, env, ctx);
      return STR_T;
    }
    default:
      return ANY;
  }
}
