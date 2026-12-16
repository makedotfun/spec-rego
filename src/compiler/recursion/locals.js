// Counts the local variables OPA's RewriteLocalVars allocates before RewriteExprTerms, and rewrites non-scalar
// rule head reference segments into generated locals as OPA's RewriteRuleHeadRefs does.

import { compareStrings } from '../../core/value.js';
import { walk } from '../../core/ast-walk.js';
import { catalogueNames } from '../../core/catalogue.js';
import { termEquals } from './terms.js';

const BUILTIN_NAMES = new Set(catalogueNames());

const eqRef = () => ({ kind: 'Ref', head: { kind: 'Var', name: 'eq', text: 'eq' }, path: [] });

export function eqExpr(lhs, rhs, text = '') {
  return {
    kind: 'Expr',
    text: '',
    negated: false,
    with: [],
    term: { kind: 'Call', text, fn: eqRef(), args: [lhs, rhs], target: { kind: 'builtin', name: 'eq' }, infix: '=' },
  };
}

export function appendBody(body, expr) {
  if (body.length === 1 && body[0].kind === 'Expr' && !body[0].negated && (body[0].with ?? []).length === 0
    && body[0].term?.kind === 'Scalar' && body[0].term.value === true) return [expr];
  return [...body, expr];
}

export function sortedModels(models) {
  return models.map((model, index) => ({ model, index }))
    .sort((a, b) => compareStrings(a.model.file, b.model.file) || a.index - b.index)
    .map((entry) => entry.model);
}

function rewriteOneHead(model, generator) {
  const head = model.headTerms;
  let changed = false;
  for (let i = 1; i < head.length; i += 1) {
    const seg = head[i];
    if (seg.kind === 'Var' || seg.kind === 'Scalar') continue;
    const name = generator();
    const local = { kind: 'Var', name, text: name };
    if (i === head.length - 1 && model.key !== null && termEquals(model.key, seg)) model.key = local;
    head[i] = local;
    model.body = appendBody(model.body, eqExpr(local, seg));
    changed = true;
  }
  if (changed) {
    model.ref = { kind: 'Ref', head: model.pkgTerms[0], path: [...model.pkgTerms.slice(1), ...head] };
  }
}

/** Rewrites non-scalar head reference segments of top-level rules, consuming `generator`. */
export function rewriteHeadRefs(models, generator) {
  for (const model of sortedModels(models)) {
    if (model.isElse) continue;
    rewriteOneHead(model, generator);
  }
}

function shadowVar(term, out) {
  out.set(term.name, term.text ?? term.name);
}

function shadowTerm(term, out) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Var': shadowVar(term, out); break;
    case 'Scalar': break;
    case 'Ref':
      shadowTerm(term.head, out);
      for (const seg of term.path) shadowTerm(seg, out);
      break;
    case 'Call':
      for (const seg of term.fn?.path ?? []) shadowTerm(seg, out);
      for (const arg of term.args) shadowTerm(arg, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) shadowTerm(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        shadowTerm(k, out);
        shadowTerm(v, out);
      }
      break;
    case 'Every':
      shadowTerm(term.domain, out);
      break;
    default:
      break;
  }
}

function shadowExpr(expr, out) {
  if (expr.kind !== 'Expr' || expr.negated) return;
  const term = expr.term;
  if (term?.kind === 'Every') shadowTerm(term.domain, out);
  else if (term?.kind !== 'And' && term?.kind !== 'Or') shadowTerm(term, out);
}

function shadowWithTerm(term, out) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  if (term.kind === 'Ref') {
    for (const seg of term.path) shadowTerm(seg, out);
    return;
  }
  shadowTerm(term, out);
}

export function builtinShadowSymbols(model) {
  const body = model.body ?? [];
  const result = new Map();
  if (body.length === 0) return result;
  if (body.length === 1 && body[0].kind === 'Expr' && !body[0].negated
    && (body[0].with ?? []).length === 0 && body[0].term?.kind === 'Scalar' && body[0].term.value === true) return result;
  const bodyVars = new Map();
  for (const expr of body) shadowExpr(expr, bodyVars);
  const declared = new Set(model.declaredSymbols ?? []);
  const argVars = new Map();
  for (const arg of model.args ?? []) shadowTerm(arg, argVars);
  for (const name of argVars.keys()) declared.add(name);
  const withVars = new Map();
  walk(body, (node) => {
    for (const mod of Array.isArray(node.with) ? node.with : []) {
      shadowWithTerm(mod.target, withVars);
      shadowWithTerm(mod.value, withVars);
    }
    return true;
  });
  for (const [symbol, text] of bodyVars) {
    if (BUILTIN_NAMES.has(text) && !declared.has(symbol) && !withVars.has(symbol)) result.set(symbol, text);
  }
  return result;
}

function countBuiltinShadows(model) {
  return builtinShadowSymbols(model).size;
}

function countPattern(term) {
  if (term === null || term === undefined) return 0;
  if (term.kind === 'Var') return 1;
  if (term.kind === 'ArrayTerm') return term.items.reduce((n, x) => n + countPattern(x), 0);
  if (term.kind === 'ObjectTerm') return term.entries.reduce((n, [, v]) => n + countPattern(v), 0);
  return 0;
}

function countArgs(term, seen) {
  if (term === null || term === undefined) return 0;
  if (term.kind === 'Var') {
    if (term.text === '_') return 1;
    const key = term.text ?? term.name;
    if (seen.has(key)) return 0;
    seen.add(key);
    return 1;
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items.reduce((n, x) => n + countArgs(x, seen), 0);
  if (term.kind === 'ObjectTerm') return term.entries.reduce((n, [, v]) => n + countArgs(v, seen), 0);
  if (term.kind === 'Ref') {
    return countArgs(term.head, seen) + term.path.reduce((n, x) => n + countArgs(x, seen), 0);
  }
  return 0;
}

function countEvery(term) {
  let n = 0;
  if (term.implicitKey) n += 1;
  else if (term.key?.kind === 'Var' && term.key.text !== '_') n += 1;
  if (term.value?.kind === 'Var' && term.value.text !== '_') n += 1;
  return n;
}

function countClosure(term, countBody) {
  const n = countBody(term.body);
  if (term.kind === 'ObjectCompr') return n + countTermDecls(term.key, countBody) + countTermDecls(term.value, countBody);
  return n + countTermDecls(term.term, countBody);
}

function countCall(term, countBody) {
  return countTermDecls(term.fn, countBody) + term.args.reduce((n, a) => n + countTermDecls(a, countBody), 0);
}

function countTermDecls(term, countBody) {
  if (term === null || term === undefined) return 0;
  switch (term.kind) {
    case 'Call': return countCall(term, countBody);
    case 'Ref': return countTermDecls(term.head, countBody)
      + term.path.reduce((n, x) => n + countTermDecls(x, countBody), 0);
    case 'ArrayTerm':
    case 'SetTerm': return term.items.reduce((n, x) => n + countTermDecls(x, countBody), 0);
    case 'ObjectTerm':
      return term.entries.reduce((n, [k, v]) => n + countTermDecls(k, countBody) + countTermDecls(v, countBody), 0);
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': return countClosure(term, countBody);
    case 'Template':
      return term.parts.reduce((n, p) => n + (typeof p === 'string' ? 0 : countTermDecls(p, countBody)), 0);
    case 'Every':
      return countEvery(term) + countTermDecls(term.domain, countBody) + countBody(term.body);
    case 'And':
    case 'Or': return countBody(term.left) + countBody(term.right);
    default: return 0;
  }
}

const isAssign = (expr) => expr?.term?.kind === 'Call'
  && (expr.term.target?.name === 'assign' || expr.term.infix === ':=');

function countWith(expr, countBody) {
  return (expr.with ?? []).reduce((n, m) => n + countTermDecls(m.target, countBody)
    + countTermDecls(m.value, countBody), 0);
}

function countExpr(expr, countBody) {
  if (expr.kind !== 'Expr') return 0;
  if (isAssign(expr)) {
    const [, rhs] = expr.term.args;
    return countTermDecls(rhs, countBody) + countWith(expr, countBody) + countPattern(expr.term.args[0]);
  }
  return (expr.localDecls ?? 0) + countTermDecls(expr.term, countBody) + countWith(expr, countBody);
}

function countBody(body) {
  return body.reduce((n, expr) => n + countExpr(expr, countBody), 0);
}

/** The number of generated locals OPA's RewriteLocalVars allocates across `models`. */
export function countLocalVars(models, extraLocals = 0) {
  let total = extraLocals;
  for (const model of sortedModels(models)) {
    total += countBuiltinShadows(model);
    if (!model.isElse) {
      const seen = new Set();
      total += (model.args ?? []).reduce((n, arg) => n + countArgs(arg, seen), 0);
    }
    total += (model.args ?? []).reduce((n, arg) => n + countTermDecls(arg, countBody), 0);
    total += countTermDecls(model.key, countBody) + countTermDecls(model.value, countBody);
    total += countBody(model.body);
  }
  return total;
}
