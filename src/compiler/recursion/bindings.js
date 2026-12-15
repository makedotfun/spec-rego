// What a rule body says about its variables, for the recursion stage: the finite constant values
// a variable bound ahead of a ref can hold (so a dynamic ref is narrowed to the rules it can
// really select), and where a variable gets its value (so a message can say so). Only the
// top-level body is read, and only bindings ahead of the ref, as OPA v1.23.0's graph is built
// before safety reorders anything.
//
// Adapted from OPA v1.23.0 (v1/ast/compile.go), Copyright 2016 The OPA Authors, Apache License
// 2.0; see docs/leaves/L033-recursion.md.

import { catalogueEntry } from '../../core/catalogue.js';
import {
  constantValue, isConstant, memberAt, refTerms, scalarTerm, valueMembers, varTerm,
} from './terms.js';

/** The most concrete refs one ref is narrowed into; a larger enumeration stays dynamic. */
const MAX_EXPANSION = 64;

const builtinOf = (call) => (call?.kind === 'Call' && call.target?.kind === 'builtin' ? call.target.name : null);

// A membership read as the equality OPA's parser leaves: the value is the domain at its key.
function membership(value, domain, key) {
  return [value, { kind: 'Ref', head: domain, path: [key ?? varTerm('_$member')] }];
}

/**
 * The two sides of a literal OPA reads as an equality (`=`, `:=` once its locals are rewritten,
 * and membership), or null. A negated literal or one with modifiers binds nothing here.
 */
export function equalityOf(literal) {
  if (literal.negated || (literal.with?.length ?? 0) > 0) return null;
  if (literal.kind === 'SomeIn') return membership(literal.value, literal.domain, literal.key);
  if (literal.kind !== 'Expr') return null;
  const name = builtinOf(literal.term);
  const args = literal.term.args ?? [];
  if ((name === 'eq' || name === 'assign') && args.length === 2) return args;
  if (name === 'internal.member_2' && args.length === 2) return membership(args[0], args[1], null);
  if (name === 'internal.member_3' && args.length === 3) return membership(args[1], args[2], args[0]);
  return null;
}

function refValues(ref, known) {
  let values = termValues(ref.head, known);
  if (values === null) return null;
  for (const seg of ref.path) {
    const next = [];
    const key = constantValue(seg);
    for (const value of values) {
      if (key !== undefined) {
        const member = memberAt(value, key);
        if (member !== undefined) next.push(member);
      } else {
        const members = valueMembers(value);
        if (members === null) return null;
        next.push(...members);
      }
    }
    if (next.length > MAX_EXPANSION) return null;
    values = next;
  }
  return values;
}

/** The constant values `term` can take, [] for provably none, or null when they are not known. */
function termValues(term, known) {
  if (term.kind === 'Var') return known.get(term.name) ?? null;
  if (term.kind === 'Ref') return refValues(term, known);
  const value = constantValue(term);
  return value === undefined ? null : [value];
}

function varBinding(sides, known) {
  for (const [side, other] of [sides, [...sides].reverse()]) {
    if (side.kind !== 'Var') continue;
    const values = termValues(other, known);
    if (values !== null) return { name: side.name, values };
  }
  return null;
}

/**
 * The variables of `body` that range over finite constant values, in body order, the first
 * binding of each: a binding counts only if what it reads was bound ahead of it.
 */
export function orderedBindings(body) {
  const bindings = [];
  const known = new Map();
  body.forEach((literal, index) => {
    const sides = equalityOf(literal);
    if (sides === null) return;
    const binding = varBinding(sides, known);
    if (binding === null || known.has(binding.name)) return;
    known.set(binding.name, binding.values);
    bindings.push({ index, ...binding });
  });
  return bindings;
}

/** The values of the variables bound ahead of the expression at `index`. */
export function knownBefore(bindings, index) {
  const known = new Map();
  for (const b of bindings) if (b.index < index) known.set(b.name, b.values);
  return known;
}

/**
 * The concrete refs `terms` can resolve to, each variable term of known values replaced. A term
 * that cannot be resolved, or whose expansion would not pay for itself, is left as it stands, so
 * the answer is never narrower than the policy can reference, and never empty.
 */
export function expandRef(terms, known) {
  let expanded = [terms];
  for (let i = 1; i < terms.length; i += 1) {
    if (isConstant(terms[i])) continue;
    const values = termValues(terms[i], known);
    if (values === null || values.length === 0) continue;
    if (expanded.length * values.length > MAX_EXPANSION) continue;
    expanded = expanded.flatMap((prefix) => values.map((v) => prefix.map((t, j) => (j === i ? scalarTerm(v) : t))));
  }
  return expanded;
}

// The builtin a call's value is computed by, where the call is one a message can name.
function computedBy(term) {
  const name = builtinOf(term);
  return name !== null && name !== 'eq' && name !== 'assign' && catalogueEntry(name) !== undefined ? name : null;
}

function bodyBindings(body, index) {
  const bindings = new Map();
  const outputs = new Map();
  for (const literal of body.slice(0, Math.min(index, body.length))) {
    const sides = equalityOf(literal);
    if (sides !== null) {
      for (const [side, other] of [sides, [...sides].reverse()]) {
        if (side.kind !== 'Var') continue;
        if (!bindings.has(side.name)) bindings.set(side.name, other);
        const name = computedBy(other);
        if (name !== null) outputs.set(side.name, name);
      }
      continue;
    }
    // A builtin call given one argument more than its arity: the last is its output.
    const call = literal.kind === 'Expr' && !literal.negated ? literal.term : null;
    const name = computedBy(call);
    const last = call?.args?.[call.args.length - 1];
    if (name !== null && call.args.length === catalogueEntry(name).arity + 1 && last?.kind === 'Var') {
      outputs.set(last.name, name);
    }
  }
  return { bindings, outputs };
}

function headOrigins(rule) {
  const head = new Map();
  for (const seg of rule.ref.path) if (seg.kind === 'Var') head.set(seg.name, 'headKey');
  if (rule.key?.kind === 'Var') head.set(rule.key.name, 'headKey');
  for (const arg of rule.args ?? []) if (arg.kind === 'Var') head.set(arg.name, 'headArg');
  return head;
}

function collectionValue(term, bindings, depth) {
  let current = term;
  for (let d = depth; d <= bindings.size && current?.kind === 'Var'; d += 1) {
    current = bindings.get(current.name);
    if (current === undefined) return undefined;
  }
  const value = current === undefined ? undefined : constantValue(current);
  return value !== undefined && valueMembers(value) !== null ? value : undefined;
}

function constantPrefix(terms) {
  const out = [terms[0]];
  for (const term of terms.slice(1)) {
    if (!isConstant(term)) break;
    out.push(term);
  }
  return out;
}

function refOrigin(ref, bindings, depth) {
  const terms = refTerms(ref);
  const root = ref.head.kind === 'Var' ? ref.head.name : null;
  if (root === 'input' || root === 'data') {
    return { kind: root === 'input' ? 'input' : 'rule', ref: constantPrefix(terms) };
  }
  if (terms.length === 2 && !isConstant(terms[1])) {
    const collection = collectionValue(ref.head, bindings, depth);
    if (collection !== undefined) return { kind: 'collection', collection };
  }
  return null;
}

/**
 * Where the variables of `terms`, in the expression at `index` of `rule`'s body (the head past
 * its end), get their values: a Map from a name to {kind, ref?, collection?, builtin?}.
 */
export function varOrigins(rule, body, index, terms) {
  const { bindings, outputs } = bodyBindings(body, index);
  const head = headOrigins(rule);
  const resolve = (name, depth) => {
    if (depth > body.length) return null;
    if (outputs.has(name)) return { kind: 'builtin', builtin: outputs.get(name) };
    const bound = bindings.get(name);
    if (bound?.kind === 'Var') return resolve(bound.name, depth + 1);
    if (bound?.kind === 'Ref') {
      const origin = refOrigin(bound, bindings, depth);
      if (origin !== null) return origin;
    }
    return head.has(name) ? { kind: head.get(name) } : null;
  };
  const origins = new Map();
  for (const term of terms.slice(1)) {
    if (term.kind !== 'Var') continue;
    const origin = resolve(term.name, 0);
    if (origin !== null) origins.set(term.name, origin);
  }
  return origins;
}
