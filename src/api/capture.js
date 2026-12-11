// L001-api, the capture rewrite at the result level (DESIGN.md "Where OPA v1.23.0 decides"): OPA rewrites a query
// so a single term becomes `eq(term, __localqN__)` and a call without an output argument gains a capture variable,
// then appends a generated literal holding that variable when `checkCapture` is true. The `eq` special is another
// leaf's stub, so this file does the same thing without rewriting: it evaluates the body as written, and for each
// env it yields, it reads each top-level expression's value off the env. A captured `false` drops the row when
// `checkCapture` is true (the generated literal would fail); a lone expression with no iteration shows its value
// even when `false`.

import { catalogueEntry } from '../core/catalogue.js';
import { first } from '../core/eval.js';
import { treeNodeAt } from '../compiler/modules.js';

/** Whether a term is a comprehension (an array, object or set comprehension). */
function isComprehension(term) {
  return term.kind === 'ArrayCompr' || term.kind === 'ObjectCompr' || term.kind === 'SetCompr';
}

/** The dotted name of a ref, or null when it is not a plain ref of string segments. */
function dottedName(ref) {
  if (ref.kind === 'Var') return ref.name;
  if (ref.kind !== 'Ref') return null;
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

/** Whether a ref iterates: a Var as a non-head segment, or its head iterates. */
function refIterates(term) {
  for (const seg of term.path) if (seg.kind === 'Var') return true;
  return termIterates(term.head);
}

/** Whether a call iterates: its function or any argument iterates. */
function callIterates(term) {
  if (termIterates(term.fn)) return true;
  for (const arg of term.args) if (termIterates(arg)) return true;
  return false;
}

/** Whether a collection term iterates: any element (or, for an object, any key or value) iterates. */
function collectionIterates(term) {
  if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) if (termIterates(k) || termIterates(v)) return true;
    return false;
  }
  for (const item of term.items) if (termIterates(item)) return true;
  return false;
}

/** Whether a comprehension iterates: its term, key, value, or any body literal iterates. */
function comprIterates(term) {
  if (termIterates(term.term)) return true;
  if (term.kind === 'ObjectCompr' && (termIterates(term.key) || termIterates(term.value))) return true;
  return term.body.some((l) => literalIterates(l));
}

/** Whether `term` (or anything inside it) iterates: a comprehension, or a ref with a Var as a non-head segment. */
function termIterates(term) {
  if (term === null || typeof term !== 'object') return false;
  if (isComprehension(term)) return true;
  if (term.kind === 'Ref') return refIterates(term);
  if (term.kind === 'Call') return callIterates(term);
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm' || term.kind === 'ObjectTerm') {
    return collectionIterates(term);
  }
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    return comprIterates(term);
  }
  return false;
}

/** Whether a literal (or anything inside it) iterates. */
function literalIterates(literal) {
  if (literal.kind === 'Expr') return termIterates(literal.term);
  if (literal.kind === 'SomeIn' || literal.kind === 'Every') {
    if (termIterates(literal.domain)) return true;
    if (literal.kind === 'Every') return literal.body.some((l) => literalIterates(l));
    return false;
  }
  if (literal.kind === 'And' || literal.kind === 'Or') {
    return literalIterates(literal.left) || literalIterates(literal.right);
  }
  for (const w of literal.with || []) if (termIterates(w.target) || termIterates(w.value)) return true;
  return false;
}

/** iteration(body): whether the query body iterates (OPA's iteration(), rego.go). */
export function iteration(body) {
  return body.some((l) => literalIterates(l));
}

/** Whether a call term is an `=` or `:=` (an equality or assignment: no capture, value `true`). */
export function isEqAssign(term) {
  if (term.kind !== 'Call') return false;
  const name = dottedName(term.fn);
  return name === 'eq' || name === 'assign';
}

/** The arity of a call's target (a builtin's catalogue arity, or a function rule set's argument count). */
function targetArity(term, env) {
  const target = term.target;
  if (target === null || target === undefined) return undefined;
  if (target.kind === 'builtin') {
    const entry = catalogueEntry(target.name);
    return entry === undefined ? undefined : entry.arity;
  }
  if (target.kind === 'function') {
    const node = treeNodeAt(env.ctx.program.tree, target.path);
    if (node === undefined || node.rules === null) return undefined;
    const firstRule = node.rules.rules[0] || node.rules.default;
    if (firstRule === undefined || firstRule === null) return undefined;
    return firstRule.args === null ? 0 : firstRule.args.length;
  }
  return undefined;
}

/** Whether a call term already carries an output argument (one more argument than its target's arity). */
export function callHasOutput(term, env) {
  if (term.kind !== 'Call') return false;
  const arity = targetArity(term, env);
  if (arity === undefined) return false;
  return term.args.length === arity + 1;
}

/**
 * The value of one top-level expression under `env`, or undefined when it has none: negated and `=`/`:=`
 * expressions are `true`; a call with an output argument is `true`; any other single term or call is its value.
 */
export function expressionValue(literal, env) {
  if (literal.negated) return true;
  if (literal.kind !== 'Expr') return true;
  const term = literal.term;
  if (isEqAssign(term)) return true;
  if (callHasOutput(term, env)) return true;
  const pair = first(term, env);
  if (pair === undefined) return undefined;
  return pair[0];
}

/**
 * buildRow(body, env, checkCapture): the result row of one env the query body yields, or null when the row drops
 * (a captured expression is undefined, or `false` while `checkCapture` holds). `bindings` holds every bound user
 * variable except `_`-named wildcards and generated names, and is left out when there is none.
 */
export function buildRow(body, env, checkCapture) {
  const expressions = [];
  for (const lit of body) {
    const value = expressionValue(lit, env);
    if (value === undefined) return null;
    if (checkCapture && value === false) return null;
    expressions.push({ text: lit.text, value });
  }
  const bindings = {};
  for (const name of env.names()) {
    if (name.startsWith('_$') || name.startsWith('__local')) continue;
    bindings[name] = env.lookup(name);
  }
  const row = { expressions };
  if (Object.keys(bindings).length > 0) row.bindings = bindings;
  return row;
}
