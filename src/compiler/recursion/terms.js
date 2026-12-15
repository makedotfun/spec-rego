// Terms and refs as the recursion stage reads them: which terms are constant and what value they
// hold, the text OPA's ast prints a term or a ref in, and the refs and variables under a node.
// A ref here is often an array of terms, its head first, as OPA's ast.Ref is.
//
// The behaviour follows OPA v1.23.0 (v1/ast), Copyright 2016 The OPA Authors, Apache License 2.0;
// see docs/leaves/L033-recursion.md.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';
import { arrayOf, compare, objectOf, RegoObject, RegoSet, setOf } from '../../core/value.js';

const KEYWORD_SET = new Set(KEYWORDS);
const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;

/** A scalar term holding `value`, and a variable term named `name`. */
export const scalarTerm = (value) => ({ kind: 'Scalar', value });
export const varTerm = (name) => ({ kind: 'Var', name });

/** The name a variable prints under: its source name where a rewrite renamed it, `_` for a wildcard. */
export function varText(term) {
  if (/^_\$\d+$/.test(term.name)) return '_';
  return typeof term.text === 'string' && (IDENT.test(term.text) || term.text === '_') ? term.text : term.name;
}

function constantItems(items) {
  const values = items.map(constantValue);
  return values.some((v) => v === undefined) ? undefined : values;
}

/**
 * The value of a constant term (a scalar, or a collection of constants), or undefined when the term
 * is not constant. No Rego value is undefined, so the one answer says both.
 */
export function constantValue(term) {
  if (term === null || term === undefined) return undefined;
  if (term.kind === 'Scalar') return term.value;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const values = constantItems(term.items);
    if (values === undefined) return undefined;
    return term.kind === 'ArrayTerm' ? arrayOf(values) : setOf(values);
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = term.entries.map(([k, v]) => [constantValue(k), constantValue(v)]);
    return pairs.some(([k, v]) => k === undefined || v === undefined) ? undefined : objectOf(pairs);
  }
  return undefined;
}

export const isConstant = (term) => constantValue(term) !== undefined;

/** Every member of a constant collection, or null when `value` is none. */
export function valueMembers(value) {
  if (Array.isArray(value)) return [...value];
  if (value instanceof RegoSet) return value.values();
  if (value instanceof RegoObject) return value.entries().map(([, v]) => v);
  return null;
}

/** The member of `value` at `key`, as OPA's ast.Value Get reads it, or undefined. */
export function memberAt(value, key) {
  if (Array.isArray(value)) {
    const n = typeof key === 'object' && key !== null ? Number(key.text) : NaN;
    return Number.isInteger(n) && n >= 0 && n < value.length ? value[n] : undefined;
  }
  if (value instanceof RegoObject) return value.entries().find(([k]) => compare(k, key) === 0)?.[1];
  if (value instanceof RegoSet) return value.values().find((v) => compare(v, key) === 0);
  return undefined;
}

/** The terms of a Ref node, its head first. */
export const refTerms = (ref) => [ref.head, ...ref.path];

/** The text of a ref of `terms`: a plain identifier segment dotted, every other bracketed. */
export function refText(terms) {
  let text = termText(terms[0]);
  for (const seg of terms.slice(1)) {
    const value = seg.kind === 'Scalar' ? seg.value : undefined;
    if (typeof value === 'string' && IDENT.test(value) && !KEYWORD_SET.has(value)) text += `.${value}`;
    else text += `[${termText(seg)}]`;
  }
  return text;
}

function callText(term) {
  const name = term.target?.kind === 'builtin' ? term.target.name : refText(refTerms(term.fn));
  return `${name}(${term.args.map(termText).join(', ')})`;
}

function collectionText(term) {
  if (term.kind === 'ObjectTerm') {
    return `{${term.entries.map(([k, v]) => `${termText(k)}: ${termText(v)}`).join(', ')}}`;
  }
  const [open, close] = term.kind === 'ArrayTerm' ? ['[', ']'] : ['{', '}'];
  if (term.kind === 'SetTerm' && term.items.length === 0) return 'set()';
  return `${open}${term.items.map(termText).join(', ')}${close}`;
}

/** The text OPA's ast prints `term` in, as far as a recursion message can name one. */
export function termText(term) {
  const value = constantValue(term);
  if (value !== undefined) return textOf(value);
  if (term.kind === 'Var') return varText(term);
  if (term.kind === 'Ref') return refText(refTerms(term));
  if (term.kind === 'Call') return callText(term);
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm' || term.kind === 'ObjectTerm') {
    return collectionText(term);
  }
  return term.text ?? term.kind;
}

/** A key two terms share exactly when OPA's Term.Equal holds of them, for the terms a message names. */
export function termKey(term) {
  const value = constantValue(term);
  if (value !== undefined) return `c:${textOf(value)}`;
  if (term.kind === 'Var') return `v:${term.name}`;
  if (term.kind === 'Ref') return `r:${refTerms(term).map(termKey).join('/')}`;
  if (term.kind === 'Call') return `f:${termText(term)}`;
  return `${term.kind}:${termText(term)}`;
}

const isNode = (v) => v !== null && typeof v === 'object' && typeof v.kind === 'string';

// Walks `value` and everything under it, calling `visit` on each node; a literal's `with` values
// are read, never its targets (a target is replaced, not evaluated), and a call's target record
// is no node.
function traverse(value, visit) {
  if (Array.isArray(value)) {
    for (const item of value) traverse(item, visit);
    return;
  }
  if (!isNode(value)) return;
  visit(value);
  for (const [field, child] of Object.entries(value)) {
    if (field === 'target' && value.kind === 'Call') continue;
    if (field === 'with') {
      for (const mod of child ?? []) traverse(mod.value, visit);
    } else if (field !== 'kind' && field !== 'text') traverse(child, visit);
  }
}

/**
 * Every ref under `node`, a ref before the refs inside it and a call's function before its
 * arguments, as OPA's WalkRefs meets them.
 */
export function refsIn(node) {
  const out = [];
  traverse(node, (n) => {
    if (n.kind === 'Ref') out.push(n);
  });
  return out;
}

/** The names of every variable under `node`. */
export function varsIn(node, into = new Set()) {
  traverse(node, (n) => {
    if (n.kind === 'Var') into.add(n.name);
  });
  return into;
}
