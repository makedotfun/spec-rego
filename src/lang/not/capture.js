// Existential variables in a negated expression (L021-not): a variable bound only inside the
// negation by a virtual ref — a ref into a document rules generate — is captured there, so
// `not data.test.r[x] + 1 == 2` holds exactly when no `x` makes the sum 2, not when some `x`
// makes it differ. A variable bound only inside the negation any other way — by a base ref's
// iteration, a call's output, a unification — is unsafe there, as OPA's safety judges it. This
// module reads which variables a negated expression binds and reads, splits what the compiler
// lifted out of it by where OPA evaluates it, puts the inside part back, and repairs the bodies
// safety split apart: safety schedules a negated expression's calls as body literals of their
// own, binding an existential variable in the body around the negation, where OPA captures it
// inside.

import { treeNodeAt } from '../../compiler/modules.js';

export const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

// The variable names a body binds for the scope around it: what its positive literals bind.
function boundInBody(body) {
  const out = new Set();
  for (const lit of body ?? []) {
    if (lit.negated) continue;
    for (const name of boundByLiteral(lit)) out.add(name);
  }
  return out;
}

// The locals a comprehension adds to its scope.
function comprehensionLocals(node, locals) {
  const inner = new Set(locals);
  for (const name of boundInBody(node.body)) inner.add(name);
  for (const term of [node.key, node.value]) if (term) boundWalk(term, false, inner, inner);
  return inner;
}

// Visits every node of `term` with the locals in scope there: a comprehension's own bound
// variables are local to it, and a call's function ref names the function rather than reading a
// variable (only its path segments read).
export function walkScoped(term, locals, visit) {
  if (term === null || typeof term !== 'object') return;
  if (Array.isArray(term)) {
    for (const item of term) walkScoped(item, locals, visit);
    return;
  }
  visit(term, locals);
  if (COMPREHENSIONS.has(term.kind)) {
    const inner = comprehensionLocals(term, locals);
    for (const value of Object.values(term)) walkScoped(value, inner, visit);
    return;
  }
  if (term.kind === 'Call') {
    if (term.fn?.kind === 'Ref') for (const seg of term.fn.path ?? []) walkScoped(seg, locals, visit);
    for (const arg of term.args ?? []) walkScoped(arg, locals, visit);
    return;
  }
  for (const value of Object.values(term)) walkScoped(value, locals, visit);
}

/** The variable names `term` reads from outside itself. */
export function freeVars(term, locals = new Set(), out = new Set()) {
  walkScoped(term, locals, (node, scope) => {
    if (node.kind === 'Var' && !scope.has(node.name)) out.add(node.name);
  });
  return out;
}

// Whether any rule stands at or below tree node `node`.
function subtreeHasRules(node) {
  if (!node) return false;
  if (node.rules) return true;
  for (const child of node.children.values()) if (subtreeHasRules(child)) return true;
  return false;
}

// Whether ref `ref` reads a document rules generate: a `data` ref whose static path reaches a
// rule or a package of rules, a ref over a local variable's value, or a ref over a call's or
// comprehension's value. A base ref (`input`, or `data` outside the rule tree) is not.
function isVirtualRef(ref, tree) {
  const head = ref.head;
  if (head.kind !== 'Var') return true;
  if (head.name === 'input') return false;
  if (head.name !== 'data') return true;
  if (!tree) return false;
  const statics = [];
  for (const seg of ref.path ?? []) {
    if (seg.kind !== 'Scalar') break;
    statics.push(seg.value);
  }
  for (let k = 1; k <= statics.length; k += 1) {
    if (treeNodeAt(tree, statics.slice(0, k))?.rules) return true;
  }
  return statics.length > 0 && subtreeHasRules(treeNodeAt(tree, statics));
}

/**
 * The variables `term` binds by virtual refs: the variable segments of refs into documents
 * rules generate. These are the variables a negation captures.
 */
export function virtualBoundVars(term, tree, out = new Set()) {
  walkScoped(term, new Set(), (node, scope) => {
    if (node.kind !== 'Ref' || !isVirtualRef(node, tree)) return;
    for (const seg of node.path ?? []) {
      if (seg.kind === 'Var' && !scope.has(seg.name)) out.add(seg.name);
    }
  });
  return out;
}

const isPatternCall = (term) => term.kind === 'Call' && term.target?.kind === 'builtin'
  && (term.target.name === 'eq' || term.target.name === 'equal' || term.target.name === 'assign');

// The variables evaluating `term` binds for the body around it: ref path variables, and the
// variables of a pattern an equality or assignment reads its sides as. A call's arguments bind
// nothing but their refs; a comprehension's variables are its own.
export function boundWalk(term, inCall, locals, out) {
  if (term === null || typeof term !== 'object') return;
  if (Array.isArray(term)) {
    for (const item of term) boundWalk(item, inCall, locals, out);
    return;
  }
  if (COMPREHENSIONS.has(term.kind)) {
    const inner = comprehensionLocals(term, locals);
    for (const value of Object.values(term)) boundWalk(value, inCall, inner, out);
    return;
  }
  if (term.kind === 'Var') {
    if (!inCall && !locals.has(term.name)) out.add(term.name);
    return;
  }
  if (term.kind === 'Ref') {
    for (const seg of term.path ?? []) {
      if (seg.kind === 'Var' && !locals.has(seg.name)) out.add(seg.name);
      boundWalk(seg, true, locals, out);
    }
    return;
  }
  if (term.kind === 'Call') {
    const pattern = isPatternCall(term);
    for (const arg of term.args ?? []) boundWalk(arg, !pattern, locals, out);
    return;
  }
  for (const value of Object.values(term)) boundWalk(value, inCall, locals, out);
}

// The variables literal `lit` binds for the body around it.
export function boundByLiteral(lit) {
  const out = new Set();
  if (lit.kind === 'Some') {
    for (const v of lit.vars ?? []) out.add(v.name ?? v);
    return out;
  }
  if (lit.kind === 'SomeIn') {
    if (lit.key) boundWalk(lit.key, false, new Set(), out);
    if (lit.value) boundWalk(lit.value, false, new Set(), out);
    if (lit.domain) boundWalk(lit.domain, true, new Set(), out);
  } else if (lit.term) {
    boundWalk(lit.term, false, new Set(), out);
  }
  out.delete('input');
  out.delete('data');
  return out;
}

/**
 * The lifts split by where OPA evaluates them. A lift reading only variables bound around the
 * negation runs outside it, as the compiler lifted it. A lift reading a variable nothing outside
 * binds — an existential variable of the negation — stays inside.
 */
export function splitLifts(lifts, env) {
  const bound = new Set(['input', 'data', ...env.names()]);
  const outside = [];
  const inside = new Map();
  for (const lift of lifts) {
    const reads = [...freeVars(lift.term)].filter((name) => !bound.has(name));
    if (reads.length === 0) {
      outside.push(lift);
      bound.add(lift.name);
      for (const name of freeVars(lift.term)) bound.add(name);
    } else {
      inside.set(lift.name, lift.term);
    }
  }
  return { outside, inside };
}

/**
 * `term` with the inside lifts' variables replaced by their terms again, so the negation's inner
 * evaluation binds existential variables itself and a builtin's failure on one binding leaves the
 * others to try.
 */
export function restoreInside(term, inside) {
  if (term === null || typeof term !== 'object') return term;
  if (Array.isArray(term)) return term.map((item) => restoreInside(item, inside));
  if (term.kind === 'Var' && inside.has(term.name)) return restoreInside(inside.get(term.name), inside);
  if (term.kind === 'Scalar') return term;
  const out = {};
  for (const [key, value] of Object.entries(term)) out[key] = key === 'target' ? value : restoreInside(value, inside);
  return out;
}

const trueLiteral = (text) => ({
  kind: 'Expr',
  text,
  term: { kind: 'Scalar', value: true, text: 'true' },
  negated: false,
  with: [],
});

/** The explicit body `not { … }` over `literals`, as L037 reads it. */
export function wrapExplicitBody(literals, text, withMods = []) {
  return {
    kind: 'And',
    text,
    left: literals,
    right: [trueLiteral(text)],
    explicitLeft: true,
    explicitRight: false,
    explicitBody: true,
    negated: true,
    with: withMods,
  };
}
