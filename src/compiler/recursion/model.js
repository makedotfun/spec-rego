// Builds normalized rule models from a program (or its pre-safety snapshot), keeping original rule identities.

import { tokenize } from '../../lexer/lexer.js';
import { Scope, normalizeArgs, normalizeBody, normalizeTerm } from './normalize.js';

function pkgTermsOf(module) {
  const out = [{ kind: 'Var', name: 'data', text: 'data' }];
  for (const seg of module.package.path) out.push({ kind: 'Scalar', value: seg.value, text: seg.text });
  return out;
}

function headTermsOf(rule, scope, ctx) {
  const name = { kind: 'Scalar', value: rule.ref.head.name, text: rule.ref.head.name };
  const path = rule.ref.path.map((seg) => normalizeTerm(seg, scope, ctx));
  return [name, ...path];
}

function buildRefTerms(pkgTerms, headTerms) {
  return { kind: 'Ref', head: pkgTerms[0], path: [...pkgTerms.slice(1), ...headTerms] };
}

function rulePlaces(module) {
  const places = new Map();
  if (!module.text || module.rules.length === 0) return places;
  const { tokens } = tokenize(module.text);
  let cursor = 0;
  for (const rule of module.rules) {
    const start = tokens.find((t) => t.start >= cursor && module.text.startsWith(rule.text ?? '', t.start));
    if (start === undefined) continue;
    places.set(rule, { line: start.line, col: start.col });
    let end = start.start + (rule.text ?? '').length;
    for (let link = rule.else; link !== null && link !== undefined; link = link.else) {
      const tok = tokens.find((t) => t.start >= end && t.value === 'else');
      if (tok === undefined) break;
      places.set(link, { line: tok.line, col: tok.col });
      end = tok.start + (link.text ?? '').length;
    }
    cursor = end;
  }
  return places;
}

function buildLink(module, modIndex, link, place, pkgTerms, args, ctx) {
  const free = new Map();
  const argScope = new Scope(null, ctx.fresh, free);
  const normalizedArgs = normalizeArgs(args, argScope, ctx);
  const bodyScope = new Scope(argScope, ctx.fresh, free);
  const body = normalizeBody(link.body, bodyScope, ctx);
  const headTerms = headTermsOf(link, bodyScope, ctx);
  const declaredSymbols = new Set([...bodyScope.map.values()].map((sym) => sym.name));
  return {
    raw: link,
    module,
    moduleIndex: modIndex,
    file: `module-${modIndex}.rego`,
    line: place?.line ?? link.line ?? 1,
    col: place?.col ?? 1,
    kind: link.kind,
    pkgTerms,
    headTerms,
    ref: buildRefTerms(pkgTerms, headTerms),
    args: normalizedArgs,
    key: link.key === null || link.key === undefined ? null : normalizeTerm(link.key, bodyScope, ctx),
    value: link.value === null || link.value === undefined ? null : normalizeTerm(link.value, bodyScope, ctx),
    body,
    declaredSymbols,
    else: null,
    isElse: false,
  };
}

function buildChain(module, modIndex, rule, pkgTerms, ctx, places, rawOf) {
  const links = [];
  for (let link = rule; link !== null && link !== undefined; link = link.else) links.push(link);
  let next = null;
  for (let i = links.length - 1; i >= 0; i -= 1) {
    const link = links[i];
    const place = places.get(link) ?? (i === 0 ? { line: rule.line ?? 1, col: 1 } : { line: rule.line ?? 1, col: 1 });
    const model = buildLink(module, modIndex, link, place, pkgTerms, link.args ?? rule.args, ctx);
    model.raw = rawOf?.get(link) ?? link;
    model.else = next;
    model.isElse = i > 0;
    next = model;
  }
  return next;
}

/**
 * The normalized rules of `program`, top-level rules and their else links, in module order. Each model has
 * `ref`, `body`, `key`, `value`, `args`, `module`, `moduleIndex`, `line` and `else` (the next link of its chain).
 */
export function normalizeProgram(program, snapshot) {
  const ctx = { fresh: { n: 0 }, free: new Map(), extraLocals: 0 };
  const modules = snapshot?.modules ?? program.modules;
  const rawOf = snapshot?.rawOf;
  const models = [];
  modules.forEach((module, modIndex) => {
    const pkgTerms = pkgTermsOf(module);
    const places = rulePlaces(module);
    for (const rule of module.rules) {
      const first = buildChain(module, modIndex, rule, pkgTerms, ctx, places, rawOf);
      for (let link = first; link !== null; link = link.else) models.push(link);
    }
  });
  models.extraLocals = ctx.extraLocals;
  return models;
}

/** Whether a normalized expression is OPA's Equality (assignment was rewritten to it before the graph stage). */
export const isEqualityExpr = (expr) => expr?.kind === 'Expr' && !expr.negated
  && expr.term?.kind === 'Call'
  && ((expr.term.target?.kind === 'builtin' && (expr.term.target.name === 'eq' || expr.term.target.name === 'assign'))
    || expr.term.infix === '=' || expr.term.infix === ':=');
