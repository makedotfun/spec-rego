// The body checker (L035-type-check): walks rule bodies and the query literal by literal, in source order,
// keeping the env of each var's inferred type. A `not` literal is checked in a copy of the env, so its
// bindings do not escape; an `every` body is not type-checked (OPA does not check it), only its domain is.

import { ANY, NUM_T, STR_T, unionOf } from './unify.js';
import { flushPending, inferTerm } from './engine.js';
import { bindPattern } from './patterns.js';

/** Bind the key and value patterns of a `some ... in` / `every ... in` over the domain type `t`. */
function bindIn(key, value, t, env) {
  if (t.kind === 'array') {
    const elem = t.static !== null ? unionOf(t.static) : t.dynamic;
    if (key !== null && key !== undefined) bindPattern(key, NUM_T, env);
    bindPattern(value, elem, env);
  } else if (t.kind === 'set') {
    if (key !== null && key !== undefined) bindPattern(key, t.of, env);
    bindPattern(value, t.of, env);
  } else if (t.kind === 'object') {
    if (key !== null && key !== undefined) bindPattern(key, STR_T, env);
    const values = (t.static ?? []).map((f) => f.value);
    if (t.dynamic !== null) values.push(t.dynamic.value);
    bindPattern(value, values.length === 0 ? ANY : unionOf(values), env);
  } else {
    if (key !== null && key !== undefined) bindPattern(key, ANY, env);
    bindPattern(value, ANY, env);
  }
}

/** Check the `with` modifiers of `lit`: the values are checked, the targets are not (they are replaced, not read). */
function checkWith(lit, env, ctx) {
  for (const m of lit.with ?? []) inferTerm(m.value, env, ctx);
}

/** Check one literal in `env`, collecting errors into `ctx.errors`. */
function checkLiteral(lit, env, ctx) {
  const before = ctx.errors.length;
  const checkEnv = lit.negated === true ? new Map(env) : env;
  switch (lit.kind) {
    case 'Expr':
      ctx.topLevel = true;
      inferTerm(lit.term, checkEnv, ctx);
      break;
    case 'Some':
      for (const v of lit.vars) checkEnv.set(v.name, ANY);
      break;
    case 'SomeIn': {
      const t = inferTerm(lit.domain, checkEnv, ctx);
      bindIn(lit.key, lit.value, t, checkEnv);
      break;
    }
    case 'Every':
      inferTerm(lit.domain, checkEnv, ctx);
      break;
    case 'And':
    case 'Or': {
      const left = new Map(checkEnv);
      checkBody(lit.left, left, ctx);
      const right = new Map(checkEnv);
      checkBody(lit.right, right, ctx);
      for (const [k, v] of left) {
        if (right.has(k)) checkEnv.set(k, unionOf([v, right.get(k)]));
        else checkEnv.set(k, v);
      }
      for (const [k, v] of right) {
        if (!left.has(k)) checkEnv.set(k, v);
      }
      break;
    }
    default:
      break;
  }
  checkWith(lit, checkEnv, ctx);
  flushPending(ctx, before);
}

/** Check the body `body` in `env`, literal by literal, in source order. */
export function checkBody(body, env, ctx) {
  for (const lit of body) checkLiteral(lit, env, ctx);
}
