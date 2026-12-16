// OPA's RewriteExprTerms over the normalized model: hoist nested calls and index subjects (arrays, objects, sets,
// comprehensions and calls) into generated equality expressions ahead of the expression, and expand head terms
// whose values require evaluation into body supports.

import { appendBody, countLocalVars, eqExpr, rewriteHeadRefs, sortedModels } from './locals.js';
import { rewriteTemplates } from './templates.js';

function generated(ctx) {
  const name = ctx.generator();
  return { kind: 'Var', name, text: name };
}

function expandTerms(terms, ctx, support) {
  return terms.map((term) => expandExprTerm(term, ctx, support));
}

function expandCompr(node, ctx) {
  if (node.kind === 'ObjectCompr') {
    const keySupport = [];
    const key = expandExprTerm(node.key, ctx, keySupport);
    const valueSupport = [];
    const value = expandExprTerm(node.value, ctx, valueSupport);
    const body = expandBody([...node.body, ...keySupport, ...valueSupport], ctx);
    return { ...node, key, value, body };
  }
  const headSupport = [];
  const head = expandExprTerm(node.term, ctx, headSupport);
  const body = expandBody([...node.body, ...headSupport], ctx);
  return { ...node, term: head, body };
}

function expandRef(term, ctx, support) {
  const terms = expandTerms([term.head, ...term.path], ctx, support);
  let head = terms[0];
  const path = terms.slice(1);
  const hoist = ['ArrayTerm', 'ObjectTerm', 'SetTerm', 'ArrayCompr', 'SetCompr', 'ObjectCompr', 'Call'];
  if (hoist.includes(head.kind)) {
    const local = generated(ctx);
    support.push(eqExpr(local, head, term.text ?? ''));
    head = local;
  }
  return { kind: 'Ref', text: term.text, head, path };
}

function expandExprTerm(term, ctx, support) {
  if (term === null || term === undefined) return term;
  switch (term.kind) {
    case 'Call': {
      const args = expandTerms(term.args, ctx, support);
      const out = generated(ctx);
      support.push({
        kind: 'Expr',
        text: term.text ?? '',
        negated: false,
        with: [],
        term: { ...term, args: [...args, out] },
      });
      return out;
    }
    case 'Ref': return expandRef(term, ctx, support);
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: expandTerms(term.items, ctx, support) };
    case 'ObjectTerm':
      return {
        ...term,
        entries: term.entries.map(([k, v]) => {
          const key = expandExprTerm(k, ctx, support);
          const value = expandExprTerm(v, ctx, support);
          return [key, value];
        }),
      };
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      return expandCompr(term, ctx);
    case 'Template':
      return {
        ...term,
        parts: term.parts.map((p) => (typeof p === 'string' ? p : expandExprTerm(p, ctx, support))),
      };
    default:
      return term;
  }
}

function expandEvery(expr, ctx, extras) {
  const local = generated(ctx);
  const eq = eqExpr(local, expr.term.domain, expr.term.text ?? '');
  eq.with = expr.with;
  const expandedEq = expandExpr(eq, ctx);
  const body = expandBody(expr.term.body, ctx);
  return [...extras, ...expandedEq, {
    ...expr,
    term: { ...expr.term, domain: local, body },
  }];
}

function expandWith(expr, ctx) {
  const extras = [];
  const withMods = (expr.with ?? []).map(({ target, value }) => {
    const support = [];
    const mapped = expandExprTerm(value, ctx, support);
    extras.push(...support);
    return { target, value: mapped };
  });
  return { extras, withMods };
}

function attachWith(support, withMods) {
  if (withMods.length === 0) return support;
  for (const expr of support) expr.with = withMods;
  return support;
}

function expandCallExpr(expr, ctx, extras, withMods) {
  const support = [];
  const args = expandTerms(expr.term.args, ctx, support);
  return [...extras, ...attachWith(support, withMods), { ...expr, term: { ...expr.term, args } }];
}

function expandExpr(expr, ctx) {
  const { extras, withMods } = expandWith(expr, ctx);
  const base = { ...expr, with: withMods };
  const term = expr.term;
  if (term?.kind === 'Call') return expandCallExpr(base, ctx, extras, withMods);
  if (term?.kind === 'Every') return expandEvery(base, ctx, extras);
  if (term?.kind === 'And' || term?.kind === 'Or') {
    return [...extras, {
      ...base,
      term: { ...term, left: expandBody(term.left, ctx), right: expandBody(term.right, ctx) },
    }];
  }
  const support = [];
  const mapped = expandExprTerm(term, ctx, support);
  return [...extras, ...attachWith(support, withMods), { ...base, term: mapped }];
}

function expandBody(body, ctx) {
  const out = [];
  for (const expr of body) out.push(...expandExpr(expr, ctx));
  return out;
}

function expandHead(model, ctx) {
  const support = [];
  model.args = (model.args ?? []).map((arg) => expandExprTerm(arg, ctx, support));
  if (model.key !== null && model.key !== undefined) model.key = expandExprTerm(model.key, ctx, support);
  if (model.value !== null && model.value !== undefined) model.value = expandExprTerm(model.value, ctx, support);
  for (const expr of support) model.body = appendBody(model.body, expr);
  model.body = expandBody(model.body, ctx);
}

/** Applies OPA's RewriteRuleHeadRefs and RewriteExprTerms to every normalized rule model in place. */
export function rewriteModels(models, generator, extraLocals = 0, tree = null) {
  rewriteHeadRefs(models, generator);
  const count = countLocalVars(models, extraLocals);
  for (let i = 0; i < count; i += 1) generator();
  rewriteTemplates(models, generator, tree);
  const ctx = { generator };
  for (const model of sortedModels(models)) expandHead(model, ctx);
  return models;
}
