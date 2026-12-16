// OPA's builtin-name shadow rewrite renames a body variable named like a builtin; a call whose operator uses that
// renamed local is either a nested "called function <name> shadowed" compile error or a top-level undefined function.

import { builtinShadowSymbols } from './locals.js';
import { refString } from './terms.js';

const isEqualityOrAssign = (term) => (term?.target?.kind === 'builtin'
  && (term.target.name === 'eq' || term.target.name === 'assign'))
  || term?.infix === '=' || term?.infix === ':=';

function operatorName(fn, shadows) {
  if (fn?.kind !== 'Ref' || fn.head?.kind !== 'Var') return null;
  if (!shadows.has(fn.head.name)) return null;
  return refString(fn);
}

function walkCall(term, shadows, errors, top) {
  const name = operatorName(term.fn, shadows);
  if (name !== null) errors.push(name);
  walkNested(term.fn, shadows, errors, top);
  for (const arg of term.args) walkNested(arg, shadows, errors, top);
}

function walkRef(term, shadows, errors, top) {
  walkNested(term.head, shadows, errors, top);
  for (const seg of term.path) walkNested(seg, shadows, errors, top);
}

function walkItems(items, shadows, errors, top) {
  for (const item of items) walkNested(item, shadows, errors, top);
}

function walkEntries(entries, shadows, errors, top) {
  for (const [k, v] of entries) {
    walkNested(k, shadows, errors, top);
    walkNested(v, shadows, errors, top);
  }
}

function walkClosure(term, shadows, errors, top) {
  walkNested(term.term, shadows, errors, top);
  walkNested(term.key, shadows, errors, top);
  walkNested(term.value, shadows, errors, top);
  walkBodyNested(term.body, shadows, errors, top);
}

function walkNested(term, shadows, errors, top) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Call': walkCall(term, shadows, errors, top); break;
    case 'Ref': walkRef(term, shadows, errors, top); break;
    case 'ArrayTerm':
    case 'SetTerm': walkItems(term.items, shadows, errors, top); break;
    case 'ObjectTerm': walkEntries(term.entries, shadows, errors, top); break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': walkClosure(term, shadows, errors, top); break;
    case 'Every':
      walkNested(term.domain, shadows, errors, top);
      walkBodyNested(term.body, shadows, errors, top);
      break;
    case 'And':
    case 'Or':
      walkBodyNested(term.left, shadows, errors, top);
      walkBodyNested(term.right, shadows, errors, top);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') walkNested(part, shadows, errors, top);
      break;
    default:
      break;
  }
}

function walkWiths(expr, shadows, errors, top) {
  for (const mod of expr.with ?? []) {
    walkNested(mod.target, shadows, errors, top);
    walkNested(mod.value, shadows, errors, top);
  }
}

function walkExprNested(expr, shadows, errors, top) {
  if (expr.kind !== 'Expr') return;
  if (expr.negated) {
    walkNested(expr.term, shadows, errors, top);
    walkWiths(expr, shadows, errors, top);
    return;
  }
  const term = expr.term;
  if (term?.kind === 'Call' && !isEqualityOrAssign(term)) {
    const name = operatorName(term.fn, shadows);
    if (name !== null) top.push(name);
    for (const seg of term.fn?.path ?? []) walkNested(seg, shadows, errors, top);
    for (const arg of term.args) walkNested(arg, shadows, errors, top);
  } else {
    walkNested(term, shadows, errors, top);
  }
  walkWiths(expr, shadows, errors, top);
}

function walkBodyNested(body, shadows, errors, top) {
  for (const expr of body ?? []) walkExprNested(expr, shadows, errors, top);
}

/** Nested call shadowing errors and top-level undefined-function names for `model`. */
export function shadowCallIssues(model) {
  const shadows = builtinShadowSymbols(model);
  if (shadows.size === 0) return { nested: [], top: [] };
  const nested = [];
  const top = [];
  walkBodyNested(model.body ?? [], shadows, nested, top);
  return { nested, top };
}
