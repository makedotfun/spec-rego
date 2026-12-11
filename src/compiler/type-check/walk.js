// The body walker of L035-type-check: a body, literal by literal, in source order. A variable's
// type is set by the first constraint it meets — a comparison operand, an assign's right side, a
// call's argument — and a later constraint only verifies it, so the order a body is walked in is
// the order OPA's checker meets its constraints. `not` shares the body's scope (a condition on a
// parameter inside `not` still pins it); `some`/`every`/comprehensions scope their own variables.

import { fork, withShadow } from './ctx.js';
import { dottedNameOf } from '../modules/resolve.js';
import { ANY, isAny, join } from './types.js';

const joinAll = (ts) => ts.reduce((a, t) => (a === null ? t : join(a, t)), null) ?? ANY;

/** Bind the `some`/`every` variables of `lit` from the domain's element type. */
function bindDomain(lit, domainType, env) {
  const bind = (term, type) => { if (term !== null && term !== undefined && term.kind === 'Var') env.set(term.name, type); };
  if (isAny(domainType)) {
    if (lit.key) bind(lit.key, ANY);
    bind(lit.value, ANY);
    return;
  }
  if (domainType.kind === 'array') {
    if (lit.key) bind(lit.key, { kind: 'number' });
    bind(lit.value, domainType.dynamic !== null ? domainType.dynamic
      : (domainType.static !== null && domainType.static.length > 0 ? joinAll(domainType.static) : ANY));
    return;
  }
  if (domainType.kind === 'set') {
    if (lit.key) bind(lit.key, domainType.of);
    bind(lit.value, domainType.of);
    return;
  }
  if (domainType.kind === 'object') {
    if (lit.key) bind(lit.key, domainType.dynamic !== null ? domainType.dynamic.key : { kind: 'string' });
    bind(lit.value, domainType.dynamic !== null ? domainType.dynamic.value
      : (domainType.static !== null && domainType.static.length > 0 ? joinAll(domainType.static.map((f) => f.value)) : ANY));
  }
}

/** One literal: its term in `env`, its bindings scoped to where the language scopes them. */
function walkLiteral(lit, env, ctx, typeOf) {
  if (lit === null || lit === undefined || typeof lit !== 'object') return;
  let useCtx = ctx;
  if (lit.with !== undefined && lit.with.length > 0) {
    const shadow = new Set(ctx.shadow);
    for (const m of lit.with) {
      typeOf(m.value, env, ctx);
      const name = m.target !== null && m.target !== undefined ? dottedNameOf(m.target) : null;
      if (name !== null) shadow.add(name);
    }
    useCtx = withShadow(ctx, shadow);
  }
  switch (lit.kind) {
    case 'Expr': {
      typeOf(lit.term, env, useCtx, true);
      break;
    }
    case 'Some': {
      for (const v of lit.vars ?? []) env.set(v.name, ANY);
      break;
    }
    case 'SomeIn': {
      const dt = typeOf(lit.domain, env, useCtx);
      bindDomain(lit, dt, env);
      break;
    }
    case 'Every': {
      const dt = typeOf(lit.domain, env, useCtx);
      const sub = fork(env);
      bindDomain(lit, dt, sub);
      walkBody(lit.body, sub, useCtx, typeOf);
      break;
    }
    case 'And':
    case 'Or': {
      walkBody(lit.left, env, useCtx, typeOf);
      walkBody(lit.right, env, useCtx, typeOf);
      break;
    }
    default: break;
  }
}

/** A body, literal by literal, in source order; errors accumulate in `ctx.errors`. */
export function walkBody(body, env, ctx, typeOf) {
  for (const lit of body ?? []) walkLiteral(lit, env, ctx, typeOf);
}
