// L031-safety, what binds: the variables a literal or term binds when it runs, and a body's locals
// (DESIGN.md "Leaves"). terms.js holds what needs bound first; the two call each other only inside
// functions, never at load.

import { callArity, free, patternVars, refPathVars } from './terms.js';

/** The variables a literal binds when it runs, whatever is already bound (an over-approximation). */
export function literalProduced(lit) {
  if (lit.negated) return new Set();
  if (lit.kind === 'SomeIn') {
    const out = patternVars(lit.value);
    if (lit.key) patternVars(lit.key, out);
    return out;
  }
  if (lit.kind === 'And') {
    const out = bodyProduced(lit.left);
    for (const name of bodyProduced(lit.right)) out.add(name);
    return out;
  }
  if (lit.kind === 'Or') {
    const right = bodyProduced(lit.right);
    return new Set([...bodyProduced(lit.left)].filter((name) => right.has(name)));
  }
  if (lit.kind !== 'Expr') return new Set();
  return termProduced(lit.term);
}

/** The variables local to a body: bound anywhere in it, or-branches and nested bodies included. */
export function bodyLocalVars(body, out = new Set()) {
  for (const lit of body) {
    for (const n of literalProduced(lit)) out.add(n);
    if (lit.kind === 'Some') for (const v of lit.vars) out.add(v.name);
    if (lit.kind === 'Every') {
      if (lit.key) patternVars(lit.key, out);
      patternVars(lit.value, out);
      bodyLocalVars(lit.body, out);
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      bodyLocalVars(lit.left, out);
      bodyLocalVars(lit.right, out);
    }
    if (lit.kind === 'Expr') {
      for (const n of termProduced(lit.term)) out.add(n);
    }
  }
  return out;
}

export function bodyProduced(body) {
  const out = new Set();
  for (const lit of body) for (const name of literalProduced(lit)) out.add(name);
  return out;
}

/** The variables a term binds as an expression: ref path vars, pattern sides of `=`/`:=`/`in`, outputs. */
export function termProduced(term) {
  if (!term || typeof term !== 'object') return new Set();
  if (term.kind === 'Ref') {
    const out = new Set();
    for (const seg of term.path) {
      if (seg.kind === 'Var' && free(seg.name)) out.add(seg.name);
      else {
        for (const n of patternVars(seg)) out.add(n);
        for (const n of refPathVars(seg)) out.add(n);
      }
    }
    return out;
  }
  if (term.kind !== 'Call') return new Set();
  const name = term.target?.name;
  if (name === 'assign') {
    const out = patternVars(term.args[0]);
    for (const n of termProduced(term.args[1])) out.add(n);
    return out;
  }
  if (name === 'eq') {
    const out = patternVars(term.args[0]);
    for (const n of patternVars(term.args[1])) out.add(n);
    for (const arg of term.args) for (const n of termProduced(arg)) out.add(n);
    return out;
  }
  if (name === 'internal.member_2' || name === 'internal.member_3') {
    // A bare `x in xs` binds nothing (only `some x in xs` does); ref paths in it still iterate.
    const out = new Set();
    for (const arg of term.args) for (const n of refPathVars(arg)) out.add(n);
    return out;
  }
  const out = new Set();
  for (const arg of term.args) for (const n of termProduced(arg)) out.add(n);
  const arity = callArity(term);
  if (arity !== undefined && term.args.length === arity + 1) {
    for (const n of patternVars(term.args[arity])) out.add(n);
  }
  return out;
}

