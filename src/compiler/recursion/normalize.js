// Builds the recursive-dependency model of a compiled program: rules (else links included) with every local
// variable a distinct symbol, `:=` as equality, `some … in` as its equality, and source names kept for display.

import { ROOT_DOCUMENTS } from '../../core/syntax.js';

export class Scope {
  constructor(parent, fresh, free) {
    this.parent = parent;
    this.fresh = fresh;
    this.free = free;
    this.map = new Map();
  }

  declare(source, text) {
    const sym = { name: `v${this.fresh.n}`, text: text ?? source };
    this.fresh.n += 1;
    this.map.set(source, sym);
    return sym;
  }

  lookup(source) {
    for (let scope = this; scope !== null; scope = scope.parent) {
      const hit = scope.map.get(source);
      if (hit !== undefined) return hit;
    }
    return undefined;
  }

  freeVar(source, text) {
    let sym = this.free.get(source);
    if (sym === undefined) {
      sym = { name: `f${this.free.size}_${source}`, text: text ?? source };
      this.free.set(source, sym);
    }
    return sym;
  }
}

const varOf = (sym) => ({ kind: 'Var', name: sym.name, text: sym.text });
const rootName = (name) => ROOT_DOCUMENTS.includes(name);

function freshWildcard(ctx) {
  const name = `w${ctx.fresh.n}`;
  ctx.fresh.n += 1;
  return { kind: 'Var', name, text: '_' };
}

function resolveVar(term, scope, ctx) {
  const source = term.name;
  const text = term.text ?? source;
  if (rootName(source)) return { kind: 'Var', name: source, text: source };
  if (source === '_' || text === '_') return freshWildcard(ctx);
  const hit = scope.lookup(source);
  if (hit !== undefined) return varOf(hit);
  return varOf(scope.freeVar(source, text));
}

function declarePattern(term, scope, ctx) {
  if (term === null || term === undefined) return term;
  if (term.kind === 'Var') {
    if (term.name === '_') return freshWildcard(ctx);
    return varOf(scope.declare(term.name, term.text ?? term.name));
  }
  if (term.kind === 'ArrayTerm') return { ...term, items: term.items.map((x) => declarePattern(x, scope, ctx)) };
  if (term.kind === 'ObjectTerm') {
    return {
      ...term,
      entries: term.entries.map(([k, v]) => [normalizeTerm(k, scope, ctx), declarePattern(v, scope, ctx)]),
    };
  }
  return normalizeTerm(term, scope, ctx);
}

function normalizeWith(mods, scope, ctx) {
  return (mods ?? []).map(({ target, value }) => ({
    target: normalizeTerm(target, scope, ctx),
    value: normalizeTerm(value, scope, ctx),
  }));
}

function normalizeClosure(term, scope, ctx) {
  const child = new Scope(scope, ctx.fresh, ctx.free);
  const body = normalizeBody(term.body, child, ctx);
  if (term.kind === 'ObjectCompr') {
    return {
      ...term,
      key: normalizeTerm(term.key, child, ctx),
      value: normalizeTerm(term.value, child, ctx),
      body,
    };
  }
  return { ...term, term: normalizeTerm(term.term, child, ctx), body };
}

export function normalizeTerm(term, scope, ctx) {
  if (term === null || term === undefined) return term;
  switch (term.kind) {
    case 'Scalar': return { kind: 'Scalar', value: term.value, text: term.text };
    case 'Var': return resolveVar(term, scope, ctx);
    case 'Ref':
      return {
        kind: 'Ref',
        text: term.text,
        head: normalizeTerm(term.head, scope, ctx),
        path: term.path.map((seg) => normalizeTerm(seg, scope, ctx)),
      };
    case 'Call':
      return {
        kind: 'Call',
        text: term.text,
        fn: normalizeTerm(term.fn, scope, ctx),
        args: term.args.map((arg) => normalizeTerm(arg, scope, ctx)),
        target: term.target,
        infix: term.infix,
      };
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => normalizeTerm(item, scope, ctx)) };
    case 'ObjectTerm':
      return {
        ...term,
        entries: term.entries.map(([k, v]) => [normalizeTerm(k, scope, ctx), normalizeTerm(v, scope, ctx)]),
      };
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      return normalizeClosure(term, scope, ctx);
    case 'Template':
      return {
        ...term,
        parts: term.parts.map((p) => (typeof p === 'string' ? p : normalizeTerm(p, scope, ctx))),
        modifiers: (term.modifiers ?? []).map((mods) => normalizeWith(mods, scope, ctx)),
      };
    default:
      return term;
  }
}

const isAssign = (term) => term?.kind === 'Call'
  && (term.target?.kind === 'builtin' && term.target.name === 'assign'
    || term.infix === ':=' || (term.fn?.kind === 'Ref' && term.fn.head?.name === 'assign' && term.fn.path.length === 0));

const eqCall = (args) => ({
  kind: 'Call',
  text: '',
  fn: { kind: 'Ref', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] },
  args,
  target: { kind: 'builtin', name: 'eq' },
  infix: '=',
});

function normalizeAssignment(literal, scope, ctx) {
  const term = literal.term;
  const rhs = normalizeTerm(term.args[1], scope, ctx);
  const withMods = normalizeWith(literal.with, scope, ctx);
  const lhs = declarePattern(term.args[0], scope, ctx);
  const call = {
    kind: 'Call',
    text: term.text,
    fn: normalizeTerm(term.fn, scope, ctx),
    args: [lhs, rhs],
    target: term.target,
    infix: term.infix,
  };
  return { kind: 'Expr', term: call, negated: literal.negated, with: withMods };
}

function normalizeExprLiteral(literal, scope, ctx) {
  if (literal.term?.kind === 'Call' && isAssign(literal.term) && literal.term.args.length === 2) {
    return normalizeAssignment(literal, scope, ctx);
  }
  const term = normalizeTerm(literal.term, scope, ctx);
  const withMods = normalizeWith(literal.with, scope, ctx);
  return { kind: 'Expr', term, negated: literal.negated, with: withMods };
}

function patternVars(term) {
  if (term === null || term === undefined) return 0;
  if (term.kind === 'Var') return 1;
  if (term.kind === 'ArrayTerm') return term.items.reduce((n, x) => n + patternVars(x), 0);
  if (term.kind === 'ObjectTerm') return term.entries.reduce((n, [, v]) => n + patternVars(v), 0);
  return 0;
}

function normalizeSomeIn(literal, scope, ctx) {
  const domain = normalizeTerm(literal.domain, scope, ctx);
  const key = literal.key ? declarePattern(literal.key, scope, ctx) : freshWildcard(ctx);
  const value = declarePattern(literal.value, scope, ctx);
  const withMods = normalizeWith(literal.with, scope, ctx);
  const rhs = domain.kind === 'Ref'
    ? { kind: 'Ref', head: domain.head, path: [...domain.path, key] }
    : { kind: 'Ref', head: domain, path: [key] };
  const localDecls = (literal.key === null ? 1 : 0) + patternVars(key) + patternVars(value);
  return { kind: 'Expr', term: eqCall([value, rhs]), negated: literal.negated === true, with: withMods, localDecls };
}

function normalizeEvery(literal, scope, ctx) {
  const domain = normalizeTerm(literal.domain, scope, ctx);
  const withMods = normalizeWith(literal.with, scope, ctx);
  const child = new Scope(scope, ctx.fresh, ctx.free);
  const key = literal.key ? declarePattern(literal.key, child, ctx) : freshWildcard(ctx);
  const value = declarePattern(literal.value, child, ctx);
  const body = normalizeBody(literal.body, child, ctx);
  const term = { kind: 'Every', key, value, domain, body, text: literal.text, implicitKey: literal.key === null };
  return { kind: 'Expr', term, negated: literal.negated === true, with: withMods };
}

function normalizeLogic(literal, scope, ctx) {
  const leftScope = new Scope(scope, ctx.fresh, ctx.free);
  const rightScope = new Scope(scope, ctx.fresh, ctx.free);
  const term = {
    kind: literal.kind,
    left: normalizeBody(literal.left, leftScope, ctx),
    right: normalizeBody(literal.right, rightScope, ctx),
    explicitLeft: literal.explicitLeft,
    explicitRight: literal.explicitRight,
    grouped: literal.grouped,
  };
  return { kind: 'Expr', term, negated: literal.negated === true, with: normalizeWith(literal.with, scope, ctx) };
}

function normalizeLiteral(literal, scope, ctx) {
  switch (literal.kind) {
    case 'Expr': return [normalizeExprLiteral(literal, scope, ctx)];
    case 'Some':
      ctx.extraLocals = (ctx.extraLocals ?? 0) + literal.vars.length;
      for (const v of literal.vars) if (v.name !== '_') scope.declare(v.name, v.text ?? v.name);
      return [];
    case 'SomeIn': return [normalizeSomeIn(literal, scope, ctx)];
    case 'Every': return [normalizeEvery(literal, scope, ctx)];
    case 'And':
    case 'Or': return [normalizeLogic(literal, scope, ctx)];
    default: return [];
  }
}

export function normalizeBody(body, scope, ctx) {
  const out = [];
  for (const literal of body ?? []) out.push(...normalizeLiteral(literal, scope, ctx));
  return out;
}

export function normalizeArgs(args, scope, ctx) {
  return (args ?? []).map((arg) => declarePattern(arg, scope, ctx));
}
