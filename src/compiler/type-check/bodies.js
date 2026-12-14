// Bodies and rules for L035-type-check: checkBody walks a body in order, checkLiteral handles
// assignment and unification literals, and checkRule checks a rule's head (with the body's bindings
// already known, from a silent run) before its body, then its else chain. A rule's definition
// types — its parameter types and the types its key and value contribute — are returned for the
// inference fixed point.

import { ANY, closeType, freshVar, resolve, unify } from './ty.js';
import { scalarType } from './term-helpers.js';
import { bindVar, checkCall, checkTerm, failPass1, isAssignCall, isUnifyCall, silentCtx } from './check-term.js';

/** Bind a pattern to a type, checking the pattern's sub-terms for errors: a variable takes the type,
 *  a literal constrains it, and a composite pattern binds its parts to the matching parts. */
export function bindPattern(pattern, type, ctx, env) {
  if (pattern === null || typeof pattern !== 'object') return;
  switch (pattern.kind) {
    case 'Var':
      bindVar(env, pattern.name, type);
      return;
    case 'Scalar':
      unify(scalarType(pattern.value), type);
      return;
    case 'ArrayTerm':
      bindArrayPattern(pattern, resolve(type), ctx, env);
      return;
    case 'SetTerm':
      bindSetPattern(pattern, resolve(type), ctx, env);
      return;
    case 'ObjectTerm':
      bindObjectPattern(pattern, resolve(type), ctx, env);
      return;
    default: {
      const t = checkTerm(pattern, ctx, env);
      unify(t, type);
    }
  }
}

/** Bind an array pattern: a static tuple binds element-wise when the lengths match, a dynamic
 *  array binds every element to its element type, and a type variable takes a fresh tuple type. */
function bindArrayPattern(pattern, t, ctx, env) {
  if (t.kind === 'array' && t.static !== null && t.static.length === pattern.items.length) {
    pattern.items.forEach((item, i) => bindPattern(item, t.static[i], ctx, env));
  } else if (t.kind === 'array' && t.static === null) {
    pattern.items.forEach((item) => bindPattern(item, t.dynamic, ctx, env));
  } else if (t.kind === 'tvar') {
    const parts = pattern.items.map(() => freshVar());
    unify(t, { kind: 'array', static: parts, dynamic: null });
    pattern.items.forEach((item, i) => bindPattern(item, parts[i], ctx, env));
  } else {
    pattern.items.forEach((item) => bindPattern(item, freshVar(), ctx, env));
  }
}

/** Bind a set pattern: every element takes the set's element type, and a type variable takes a
 *  fresh set type. */
function bindSetPattern(pattern, t, ctx, env) {
  if (t.kind === 'set') pattern.items.forEach((item) => bindPattern(item, t.of, ctx, env));
  else if (t.kind === 'tvar') {
    const part = freshVar();
    unify(t, { kind: 'set', of: part });
    pattern.items.forEach((item) => bindPattern(item, part, ctx, env));
  } else pattern.items.forEach((item) => bindPattern(item, freshVar(), ctx, env));
}

/** Bind an object pattern: a string scalar key binds to the matching static field (or the dynamic
 *  value type when there is none); any other key binds through the dynamic part. */
function bindObjectPattern(pattern, t, ctx, env) {
  for (const [k, v] of pattern.entries) {
    if (k.kind === 'Scalar' && typeof k.value === 'string' && t.kind === 'object' && t.static !== null) {
      const field = t.static.find((f) => f.key === k.value);
      bindPattern(v, field ? field.value : t.dynamic ? t.dynamic.value : freshVar(), ctx, env);
    } else if (t.kind === 'object' && t.dynamic !== null) {
      if (k.kind === 'Var') bindVar(env, k.name, t.dynamic.key);
      else checkTerm(k, ctx, env);
      bindPattern(v, t.dynamic.value, ctx, env);
    } else {
      checkTerm(k, ctx, env);
      bindPattern(v, freshVar(), ctx, env);
    }
  }
}

/** Bind a rule's argument patterns to fresh parameter type variables, shared by both passes over
 *  the rule, and return the parameter types. */
function bindArgs(rule, ctx, env, params) {
  if (!rule.args) return [];
  rule.args.forEach((arg, i) => bindPattern(arg, params[i], ctx, env));
  return params;
}

/** Check one body literal. An assignment checks its right-hand side first, then binds its left-hand
 *  pattern; a unification checks both operands, then unifies them (a match error on failure); any
 *  other literal checks its term, with a call's extra argument as an output argument. A `with`
 *  clause's values are checked after the literal's term; its targets are never visited. */
export function checkLiteral(lit, ctx, env) {
  if (lit === null || typeof lit !== 'object') return;
  if (lit.kind === 'Expr') checkExprLiteral(lit.term, ctx, env);
  else if (lit.kind === 'SomeIn') checkSomeInLiteral(lit, ctx, env);
  else if (Array.isArray(lit.body)) checkBody(lit.body, ctx, new Map(env));
  else if (lit.term) checkTerm(lit.term, ctx, env);
  if (Array.isArray(lit.with)) {
    for (const w of lit.with) {
      if (w.value) checkTerm(w.value, ctx, env);
    }
  }
}

/** Check an expression literal: an assignment, a unification, a call, or any other term. */
function checkExprLiteral(term, ctx, env) {
  if (term?.kind === 'Call' && isAssignCall(term) && term.args.length === 2) {
    const rhsType = checkTerm(term.args[1], ctx, env);
    // Assigning a bare variable fixes that variable to `any` (OPA probes p26–p30): `y := x`
    // severs later constraints on `x`, so `z := x + 1` afterwards does not bind the parameter.
    if (term.args[1]?.kind === 'Var') unify(rhsType, ANY);
    bindPattern(term.args[0], rhsType, ctx, env);
  } else if (term?.kind === 'Call' && isUnifyCall(term) && term.args.length === 2) {
    const leftType = checkTerm(term.args[0], ctx, env);
    const rightType = checkTerm(term.args[1], ctx, env);
    if (!unify(leftType, rightType)) failPass1(ctx, 'match error');
  } else if (term?.kind === 'Call') {
    checkCall(term, ctx, env, true);
  } else if (term) {
    checkTerm(term, ctx, env);
  }
}

/** Check a `some … in` literal: its domain, key, and value, then its body in a child environment. */
function checkSomeInLiteral(lit, ctx, env) {
  if (lit.domain) checkTerm(lit.domain, ctx, env);
  if (lit.key) checkTerm(lit.key, ctx, env);
  if (lit.value) checkTerm(lit.value, ctx, env);
  if (Array.isArray(lit.body)) checkBody(lit.body, ctx, new Map(env));
}

/** Check a body, literal by literal, in order. */
export function checkBody(body, ctx, env) {
  for (const lit of body ?? []) checkLiteral(lit, ctx, env);
}

/** The type of the nested value a partial-object rule's remaining ref segments describe: a ground
 *  string segment is a static field, a variable segment a dynamic key, a ground number segment a
 *  tuple position, and no segments left is the rule's value itself. `segTypes` are the segments'
 *  already-computed types, so no segment is checked twice. */
function suffixType(segments, segTypes, value, ctx, env) {
  if (segments.length === 0) return value ? checkTerm(value, ctx, env) : { kind: 'boolean' };
  const [seg, ...rest] = segments;
  const [segType, ...restTypes] = segTypes;
  if (seg.kind === 'Scalar' && typeof seg.value === 'string') {
    return { kind: 'object', static: [{ key: seg.value, value: suffixType(rest, restTypes, value, ctx, env) }], dynamic: null };
  }
  if (seg.kind === 'Scalar' && typeof seg.value === 'number') {
    const index = Number(seg.text ?? seg.value);
    const parts = Array.from({ length: index + 1 }, () => ANY);
    parts[index] = suffixType(rest, restTypes, value, ctx, env);
    return { kind: 'array', static: parts, dynamic: null };
  }
  return {
    kind: 'object',
    static: null,
    dynamic: { key: closeType(segType ?? ANY), value: suffixType(rest, restTypes, value, ctx, env) },
  };
}

/** Check a rule: its argument patterns, then (silently) its body to learn the body's bindings,
 *  then its head — ref segments, key, value — then its body for real, then its else chain.
 *  Returns the definition's parameter types and the types its key and value contribute. */
export function checkRule(rule, ctx) {
  const params = (rule.args ?? []).map(() => freshVar());
  const env = new Map();
  bindArgs(rule, ctx, env, params);
  checkBody(rule.body, silentCtx(ctx), env);
  let keyType = null;
  let valueType = null;
  const segTypes = rule.ref.path.map((seg) => checkTerm(seg, ctx, env));
  if (rule.kind === 'set') {
    if (rule.key) keyType = checkTerm(rule.key, ctx, env);
  } else if (rule.kind === 'object') {
    if (rule.key) keyType = segTypes[segTypes.length - 1] ?? ANY;
    if (rule.value) valueType = checkTerm(rule.value, ctx, env);
  } else if (rule.kind === 'ref') {
    const firstVar = rule.ref.path.findIndex((s) => s.kind !== 'Scalar');
    keyType = firstVar >= 0 ? segTypes[firstVar] : ANY;
    valueType = suffixType(rule.ref.path.slice(firstVar + 1), segTypes.slice(firstVar + 1), rule.value, ctx, env);
  } else {
    if (rule.value) valueType = checkTerm(rule.value, ctx, env);
    else if (rule.kind === 'complete') valueType = { kind: 'boolean' };
  }
  const env2 = new Map();
  bindArgs(rule, silentCtx(ctx), env2, params);
  checkBody(rule.body, ctx, env2);
  let elseInfo = null;
  if (rule.else) elseInfo = checkRule(rule.else, ctx);
  return { params, keyType, valueType, elseInfo };
}
