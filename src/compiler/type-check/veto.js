// The stage-error review of L035-type-check: when a `modules` failure is none of OPA's, so the
// compiler should go on to the `functions` and `types` stages instead of stopping. Three cases,
// each a check OPA runs in a later stage than the one that failed, with a message of its own:
// a `used as reference` the type checker would lead with a builtin error instead of; an
// `undefined function` of a complete, set or object rule the functions stage calls an arity
// error; and a user-function arity error for one argument, which OPA words `argument`, not
// `arguments`. Anything else stands, so a genuine refusal is never vetoed away.

import { dottedNameOf } from '../modules/resolve.js';
import { nodeAt } from '../modules/safety.js';
import { isFunctionRef } from './refs.js';

/** True when `term` contains a function ref anywhere below it (never a call's own target). */
function containsFunctionRef(term, ctx) {
  if (term === null || term === undefined || typeof term !== 'object') return false;
  if (term.kind === 'Ref') {
    if (isFunctionRef(term, ctx)) return true;
    if (containsFunctionRef(term.head, ctx)) return true;
    return term.path.some((s) => containsFunctionRef(s, ctx));
  }
  if (term.kind === 'Call') return term.args.some((a) => containsFunctionRef(a, ctx));
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    return term.items.some((t) => containsFunctionRef(t, ctx));
  }
  if (term.kind === 'ObjectTerm') {
    return term.entries.some(([k, v]) => containsFunctionRef(k, ctx) || containsFunctionRef(v, ctx));
  }
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr') {
    return containsFunctionRef(term.term, ctx) || term.body.some((l) => literalHas(l, ctx));
  }
  if (term.kind === 'ObjectCompr') {
    return containsFunctionRef(term.key, ctx) || containsFunctionRef(term.value, ctx)
      || term.body.some((l) => literalHas(l, ctx));
  }
  if (term.kind === 'Template') {
    return term.parts.some((p) => typeof p !== 'string' && containsFunctionRef(p, ctx));
  }
  return false;
}

/** True when a body literal `lit` holds a function ref. */
function literalHas(lit, ctx) {
  if (lit === null || lit === undefined || typeof lit !== 'object') return false;
  switch (lit.kind) {
    case 'Expr': return containsFunctionRef(lit.term, ctx);
    case 'SomeIn': return containsFunctionRef(lit.domain, ctx);
    case 'Every': return containsFunctionRef(lit.domain, ctx) || lit.body.some((l) => literalHas(l, ctx));
    case 'And':
    case 'Or': return lit.left.some((l) => literalHas(l, ctx)) || lit.right.some((l) => literalHas(l, ctx));
    default: return false;
  }
}

/** True when a call of `call` puts a function ref where OPA's first error is a type error. */
function callIsTypeFirst(call, top, ctx) {
  const isPrefix = call.infix === null || call.infix === undefined;
  const isEqual = call.target?.kind === 'builtin' && call.target.name === 'equal';
  if (isPrefix) return call.args.some((a) => containsFunctionRef(a, ctx));
  if (isEqual && !top) return call.args.some((a) => containsFunctionRef(a, ctx));
  const first = call.args[0];
  if (first !== undefined && containsFunctionRef(first, ctx)) {
    // A bare function ref as the first operand ties with the call, so the ref error leads;
    // a function ref nested inside the first operand sits after the call's own position.
    return !(first.kind === 'Ref' && isFunctionRef(first, ctx));
  }
  for (let i = 1; i < call.args.length; i++) {
    if (containsFunctionRef(call.args[i], ctx)) return true;
  }
  return false;
}

function termHasTypeFirst(term, ctx, top = false) {
  if (term === null || term === undefined || typeof term !== 'object') return false;
  if (term.kind === 'Call') {
    if (callIsTypeFirst(term, top, ctx)) return true;
    return term.args.some((a) => termHasTypeFirst(a, ctx));
  }
  if (term.kind === 'Ref') {
    return term.path.some((s) => termHasTypeFirst(s, ctx));
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    return term.items.some((t) => termHasTypeFirst(t, ctx));
  }
  if (term.kind === 'ObjectTerm') {
    return term.entries.some(([k, v]) => termHasTypeFirst(k, ctx) || termHasTypeFirst(v, ctx));
  }
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr') {
    return termHasTypeFirst(term.term, ctx) || term.body.some((l) => literalHasTypeFirst(l, ctx));
  }
  if (term.kind === 'ObjectCompr') {
    return termHasTypeFirst(term.key, ctx) || termHasTypeFirst(term.value, ctx)
      || term.body.some((l) => literalHasTypeFirst(l, ctx));
  }
  if (term.kind === 'Template') {
    return term.parts.some((p) => typeof p !== 'string' && termHasTypeFirst(p, ctx));
  }
  return false;
}

function literalHasTypeFirst(lit, ctx) {
  if (lit === null || lit === undefined || typeof lit !== 'object') return false;
  switch (lit.kind) {
    case 'Expr': return termHasTypeFirst(lit.term, ctx, true);
    case 'SomeIn': return termHasTypeFirst(lit.domain, ctx);
    case 'Every': return termHasTypeFirst(lit.domain, ctx) || lit.body.some((l) => literalHasTypeFirst(l, ctx));
    case 'And':
    case 'Or': return lit.left.some((l) => literalHasTypeFirst(l, ctx)) || lit.right.some((l) => literalHasTypeFirst(l, ctx));
    default: return false;
  }
}

/** True when a module rule or the query uses a function ref where a type error leads. */
function hasTypeFirstUse(program) {
  const ctx = { tree: program.tree };
  const visitRule = (rule) => {
    if (rule.key !== null && rule.key !== undefined && termHasTypeFirst(rule.key, ctx)) return true;
    if (rule.value !== null && rule.value !== undefined && termHasTypeFirst(rule.value, ctx)) return true;
    if (rule.body.some((l) => literalHasTypeFirst(l, ctx))) return true;
    return rule.else !== null && rule.else !== undefined && visitRule(rule.else);
  };
  for (const mod of program.modules) {
    for (const rule of mod.rules) if (visitRule(rule)) return true;
  }
  return program.query.some((l) => literalHasTypeFirst(l, ctx));
}

/** The calls on `path` in the program, as {args, top, inQuery}. */
function callsOnPath(path, program) {
  const out = [];
  const visitTerm = (term, top, inQuery) => {
    if (term === null || term === undefined || typeof term !== 'object') return;
    if (term.kind === 'Call') {
      if (dottedNameOf(term.fn) === path) out.push({ args: term.args.length, top, inQuery });
      for (const a of term.args) visitTerm(a, false, inQuery);
      return;
    }
    if (term.kind === 'Ref') {
      for (const s of term.path) visitTerm(s, false, inQuery);
      return;
    }
    if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
      for (const t of term.items) visitTerm(t, false, inQuery);
      return;
    }
    if (term.kind === 'ObjectTerm') {
      for (const [k, v] of term.entries) {
        visitTerm(k, false, inQuery);
        visitTerm(v, false, inQuery);
      }
      return;
    }
    if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr') {
      visitTerm(term.term, false, inQuery);
      visitBody(term.body, inQuery);
      return;
    }
    if (term.kind === 'ObjectCompr') {
      visitTerm(term.key, false, inQuery);
      visitTerm(term.value, false, inQuery);
      visitBody(term.body, inQuery);
      return;
    }
    if (term.kind === 'Template') {
      for (const p of term.parts) if (typeof p !== 'string') visitTerm(p, false, inQuery);
    }
  };
  const visitBody = (body, inQuery) => {
    for (const lit of body ?? []) {
      if (lit.kind === 'Expr') visitTerm(lit.term, true, inQuery);
      else if (lit.kind === 'SomeIn') visitTerm(lit.domain, false, inQuery);
      else if (lit.kind === 'Every') {
        visitTerm(lit.domain, false, inQuery);
        visitBody(lit.body, inQuery);
      } else if (lit.kind === 'And' || lit.kind === 'Or') {
        visitBody(lit.left, inQuery);
        visitBody(lit.right, inQuery);
      }
      for (const m of lit.with ?? []) visitTerm(m.value, false, inQuery);
    }
  };
  const visitRule = (rule) => {
    if (rule.key) visitTerm(rule.key, false, false);
    if (rule.value) visitTerm(rule.value, false, false);
    visitBody(rule.body, false);
    if (rule.else) visitRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) visitRule(rule);
  visitBody(program.query, true);
  return out;
}

/**
 * True when `path` is a complete, set or object rule and some call on it is outside the output
 * allowance (a top-level call may carry one extra argument; a nested call may carry none).
 */
function isCompleteRuleArityCase(path, program) {
  const parts = path.split('.');
  if (parts[0] !== 'data') return false;
  const node = nodeAt(program.tree, parts.slice(1));
  if (node === undefined || node.rules === null || node.rules.kind === 'function') return false;
  return callsOnPath(path, program).some((c) => (c.top ? c.args >= 2 : c.args >= 1));
}

/** The review: true when the `modules` failure is one the later stages report better. */
export function reviewModules(name, error, program) {
  if (name !== 'modules' || program.tree === null) return false;
  const errs = error?.errors ?? [];
  if (errs.length === 0) return false;
  if (errs.every((e) => /^function .+ used as reference, not called$/.test(e.message))) {
    return hasTypeFirstUse(program);
  }
  for (const e of errs) {
    if (/^function .+ has arity \d+, got 1 arguments$/.test(e.message)) return true;
    const m = /^undefined function (.+)$/.exec(e.message);
    if (m !== null && isCompleteRuleArityCase(m[1], program)) return true;
  }
  return false;
}
