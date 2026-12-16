// OPA's RewriteTemplateStrings: each template term becomes an internal.template_string call over its parts, with
// non-variable/non-known-rule expression parts captured as a singleton set comprehension `{x | x = term}`.

import { nodeAt } from '../../core/rule-tree.js';
import { eqExpr, sortedModels } from './locals.js';

function isEmptyBody(body) {
  if (body.length === 0) return true;
  if (body.length !== 1) return false;
  const lit = body[0];
  return lit.kind === 'Expr' && !lit.negated && (lit.with ?? []).length === 0
    && lit.term?.kind === 'Scalar' && lit.term.value === true;
}

function isConstantTerm(term) {
  return term === null || term === undefined || term.kind === 'Scalar';
}

function isConstantRule(rule) {
  return isEmptyBody(rule.body ?? []) && isConstantTerm(rule.key) && isConstantTerm(rule.value)
    && (rule.ref?.path ?? []).every((seg) => seg.kind === 'Scalar')
    && (rule.args ?? []).every((arg) => arg.kind === 'Scalar');
}

function safeRuleRef(ref, tree) {
  if (ref?.kind !== 'Ref' || ref.head?.kind !== 'Var' || ref.head.name !== 'data') return false;
  if (!ref.path.every((seg) => seg.kind === 'Scalar')) return false;
  const rules = nodeAt(tree, ref.path.map((seg) => seg.value))?.rules;
  if (rules === null || rules === undefined) return false;
  const values = [...(rules.rules ?? []), ...(rules.defaults ?? [])];
  const first = values[0];
  if (first === undefined || (first.args?.length ?? 0) > 0) return false;
  if (first.default || first.kind === 'set') return true;
  if (values.length === 1 && isConstantRule(first)) return true;
  return values.slice(1).some((rule) => rule.default);
}

function eqCapture(local, term, mods) {
  const expr = eqExpr(local, term, term?.text ?? '');
  expr.with = mods ?? [];
  return expr;
}

function convertPart(part, mods, ctx) {
  if (typeof part === 'string') return { kind: 'Scalar', value: part, text: JSON.stringify(part) };
  if (part.kind === 'Scalar') return part;
  if (part.kind === 'Var') return { kind: 'SetTerm', text: '', items: [part] };
  if (part.kind === 'Ref' && safeRuleRef(part, ctx.tree)) return { kind: 'SetTerm', text: '', items: [part] };
  const name = ctx.generator();
  const local = { kind: 'Var', name, text: name };
  return { kind: 'SetCompr', text: '', term: local, body: [eqCapture(local, part, mods)] };
}

function templateCall(term, ctx) {
  const parts = term.parts.map((part, i) => convertPart(part, term.modifiers?.[i] ?? [], ctx));
  const fn = {
    kind: 'Ref',
    text: 'internal.template_string',
    head: { kind: 'Var', name: 'internal', text: 'internal' },
    path: [{ kind: 'Scalar', value: 'template_string', text: 'template_string' }],
  };
  return {
    kind: 'Call',
    text: term.text ?? '',
    fn,
    args: [{ kind: 'ArrayTerm', text: '', items: parts }],
    target: { kind: 'builtin', name: 'internal.template_string' },
    infix: null,
  };
}

function rewriteExprList(body, ctx) {
  return (body ?? []).map((expr) => rewriteExpr(expr, ctx));
}

function rewriteClosure(term, ctx) {
  const body = rewriteExprList(term.body, ctx);
  if (term.kind === 'ObjectCompr') {
    return { ...term, key: rewriteTerm(term.key, ctx), value: rewriteTerm(term.value, ctx), body };
  }
  return { ...term, term: rewriteTerm(term.term, ctx), body };
}

function rewriteTerm(term, ctx) {
  if (term === null || term === undefined) return term;
  switch (term.kind) {
    case 'Template': return templateCall(term, ctx);
    case 'Ref':
      return { ...term, head: rewriteTerm(term.head, ctx), path: term.path.map((seg) => rewriteTerm(seg, ctx)) };
    case 'Call':
      return { ...term, fn: rewriteTerm(term.fn, ctx), args: term.args.map((arg) => rewriteTerm(arg, ctx)) };
    case 'ArrayTerm':
    case 'SetTerm': return { ...term, items: term.items.map((item) => rewriteTerm(item, ctx)) };
    case 'ObjectTerm':
      return {
        ...term,
        entries: term.entries.map(([k, v]) => [rewriteTerm(k, ctx), rewriteTerm(v, ctx)]),
      };
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': return rewriteClosure(term, ctx);
    case 'Every':
      return {
        ...term,
        key: rewriteTerm(term.key, ctx),
        value: rewriteTerm(term.value, ctx),
        domain: rewriteTerm(term.domain, ctx),
        body: rewriteExprList(term.body, ctx),
      };
    case 'And':
    case 'Or':
      return { ...term, left: rewriteExprList(term.left, ctx), right: rewriteExprList(term.right, ctx) };
    default: return term;
  }
}

function rewriteExpr(expr, ctx) {
  const out = { ...expr, term: rewriteTerm(expr.term, ctx) };
  if ((expr.with ?? []).length > 0) {
    out.with = expr.with.map(({ target, value }) => ({
      target: rewriteTerm(target, ctx),
      value: rewriteTerm(value, ctx),
    }));
  }
  return out;
}

function rewriteHead(model, ctx) {
  model.args = (model.args ?? []).map((arg) => rewriteTerm(arg, ctx));
  if (model.key !== null && model.key !== undefined) model.key = rewriteTerm(model.key, ctx);
  if (model.value !== null && model.value !== undefined) model.value = rewriteTerm(model.value, ctx);
}

/** Applies OPA's RewriteTemplateStrings to every normalized model, consuming `generator` for captured parts. */
export function rewriteTemplates(models, generator, tree) {
  const ctx = { generator, tree };
  for (const model of sortedModels(models)) {
    model.body = rewriteExprList(model.body, ctx);
    rewriteHead(model, ctx);
  }
  return models;
}
