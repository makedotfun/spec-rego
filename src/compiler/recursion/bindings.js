// Narrowing and origins for L033-recursion, after OPA v1.23.0's orderedVarBindings,
// expandRefVars and varOrigins in v1/ast/compile.go: a variable a body binds ahead of a
// ref to a finite set of constant values narrows which rules that ref may select, and
// where a ref's variable gets its value is remembered for the error's cause.

import { catalogueEntry } from '../../core/catalogue.js';
import { constantValue, isConstantTerm, keysOf, memberValue, membersOf } from './terms.js';

const MAX_EXPANSION = 64;

const callName = (term) => (term.kind === 'Call' && term.target?.kind === 'builtin' ? term.target.name : null);

function dottedName(ref) {
  if (ref.kind !== 'Ref' || ref.head.kind !== 'Var') return null;
  const parts = [ref.head.name];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}
const isEquality = (literal) => literal.kind === 'Expr' && ['eq', 'assign'].includes(callName(literal.term));

/** The constant values `term` can take given `known` (a Map of var to values), or null. */
export function termValues(term, known) {
  if (term.kind === 'Var') return known.get(term.name) ?? null;
  if (term.kind === 'Ref') return refValues(term, known);
  const value = constantValue(term);
  return value === undefined ? null : [value];
}

function refValues(ref, known) {
  let values;
  if (ref.head.kind === 'Var') values = known.get(ref.head.name) ?? null;
  else values = termValues(ref.head, known);
  if (values === null) return null;
  for (const seg of ref.path) {
    const next = [];
    const key = constantValue(seg);
    for (const value of values) {
      if (key !== undefined) {
        const member = memberValue(value, key);
        if (member !== undefined) next.push(member);
      } else {
        const members = membersOf(value);
        if (members === null) return null;
        next.push(...members);
      }
    }
    if (next.length > MAX_EXPANSION) return null;
    values = next;
  }
  return values;
}

function collectionValues(domain, known, take) {
  const domains = termValues(domain, known);
  if (domains === null) return null;
  const out = [];
  for (const value of domains) {
    const taken = take(value);
    if (taken === null) return null;
    out.push(...taken);
  }
  return out;
}

// The [variable, values] pairs one top-level literal binds, given what is already known.
function literalBindings(literal, known) {
  if (literal.negated || (literal.with ?? []).length > 0) return [];
  if (literal.kind === 'SomeIn') {
    return memberBindings(literal.key, literal.value, literal.domain, known);
  }
  if (literal.kind !== 'Expr') return [];
  const name = callName(literal.term);
  const args = literal.term.args ?? [];
  if (name === 'internal.member_2') return memberBindings(null, args[0], args[1], known);
  if (name === 'internal.member_3') return memberBindings(args[0], args[1], args[2], known);
  if (!isEquality(literal) || args.length !== 2) return [];
  const [lhs, rhs] = args;
  if (lhs.kind === 'Var') {
    const values = termValues(rhs, known);
    if (values !== null) return [[lhs.name, values]];
  }
  if (rhs.kind === 'Var' && name === 'eq') {
    const values = termValues(lhs, known);
    if (values !== null) return [[rhs.name, values]];
  }
  return [];
}

function memberBindings(key, value, domain, known) {
  const out = [];
  if (key?.kind === 'Var') {
    const keys = collectionValues(domain, known, keysOf);
    if (keys !== null) out.push([key.name, keys]);
  }
  if (value?.kind === 'Var') {
    const members = collectionValues(domain, known, membersOf);
    if (members !== null) out.push([value.name, members]);
  }
  return out;
}

/**
 * The variables `body` binds to a finite set of constant values, in body order:
 * [{index, name, values}]. Only the first binding of a variable counts, and a binding
 * counts only when what it reads is already known ahead of it.
 */
export function orderedBindings(body) {
  const bindings = [];
  const known = new Map();
  body.forEach((literal, index) => {
    for (const [name, values] of literalBindings(literal, known)) {
      if (known.has(name)) continue;
      known.set(name, values);
      bindings.push({ index, name, values });
    }
  });
  return bindings;
}

/** The known values of the variables bound ahead of body index `at`, as a Map. */
export function knownBefore(bindings, at) {
  const known = new Map();
  for (const binding of bindings) {
    if (binding.index >= at) break;
    known.set(binding.name, binding.values);
  }
  return known;
}

/**
 * The concrete segment lists `segments` can resolve to, replacing each variable term
 * whose values are known. A term that cannot be resolved, or whose expansion would
 * pass the bound, is left dynamic, so the result is never narrower than the policy
 * can reference and never empty.
 */
export function expandSegments(segments, known) {
  let expanded = [segments];
  segments.forEach((seg, i) => {
    if (isConstantTerm(seg)) return;
    const values = termValues(seg, known);
    if (values === null || values.length === 0) return;
    if (expanded.length * values.length > MAX_EXPANSION) return;
    const next = [];
    for (const prefix of expanded) {
      for (const value of values) {
        const copy = [...prefix];
        copy[i] = { kind: 'Scalar', value, text: '' };
        next.push(copy);
      }
    }
    expanded = next;
  });
  return expanded;
}

function collectionValue(term, bindings, depth) {
  let current = term;
  for (let d = depth; d <= bindings.size; d += 1) {
    if (current.kind !== 'Var') break;
    current = bindings.get(current.name);
    if (current === undefined) return undefined;
  }
  const value = constantValue(current);
  return value !== undefined && membersOf(value) !== null ? value : undefined;
}

const memberRef = (domain) => ({
  kind: 'Ref',
  text: '',
  head: domain,
  path: [{ kind: 'Var', name: '_$origin', text: '_' }],
});

// The first binding term of each variable, and each builtin output variable, ahead of `at`.
function bindingTerms(body, at) {
  const bindings = new Map();
  const outputs = new Map();
  const bind = (term, value) => {
    if (term?.kind === 'Var' && !bindings.has(term.name)) bindings.set(term.name, value);
  };
  for (const literal of body.slice(0, Math.min(at, body.length))) {
    if (literal.negated || (literal.with ?? []).length > 0) continue;
    if (literal.kind === 'SomeIn') {
      bind(literal.value, memberRef(literal.domain));
      continue;
    }
    if (literal.kind !== 'Expr') continue;
    const name = callName(literal.term);
    const args = literal.term.args ?? [];
    if (isEquality(literal) && args.length === 2) {
      bind(args[0], args[1]);
      bind(args[1], args[0]);
    } else if (name === 'internal.member_2') bind(args[0], memberRef(args[1]));
    else if (name === 'internal.member_3') bind(args[1], memberRef(args[2]));
    else if (name !== null) {
      const entry = catalogueEntry(name);
      if (entry !== undefined && args.length === entry.arity + 1 && args[args.length - 1].kind === 'Var') {
        outputs.set(args[args.length - 1].name, name);
      }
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

/**
 * Where the variables in `segments`, in the body expression at `at` of `rule`, get
 * their values: a Map of var name to {kind, ref?, collection?, builtin?}.
 */
export function varOrigins(rule, at, segments) {
  const { bindings, outputs } = bindingTerms(rule.body, at);
  const head = headOrigins(rule);

  const resolve = (name, depth) => {
    if (depth > rule.body.length) return undefined;
    if (outputs.has(name)) return { kind: 'builtin', builtin: outputs.get(name) };
    const term = bindings.get(name);
    if (term !== undefined) {
      if (term.kind === 'Var') return resolve(term.name, depth + 1);
      if (term.kind === 'Call') {
        const builtin = callName(term) ?? dottedName(term.fn);
        if (builtin !== null && !builtin.startsWith('data.')) return { kind: 'builtin', builtin };
      }
      if (term.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'input') {
        return { kind: 'input', ref: term };
      }
      if (term.kind === 'Ref' && term.head.kind === 'Var' && term.head.name === 'data') {
        return { kind: 'rule', ref: term };
      }
      if (term.kind === 'Ref' && term.path.length === 1 && !isConstantTerm(term.path[0])) {
        if (term.head.kind === 'Ref' && term.head.head.kind === 'Var'
          && (term.head.head.name === 'data' || term.head.head.name === 'input')) {
          return { kind: term.head.head.name === 'data' ? 'rule' : 'input', ref: term.head };
        }
        const collection = collectionValue(term.head, bindings, depth);
        if (collection !== undefined) return { kind: 'collection', collection };
      }
    }
    return head.has(name) ? { kind: head.get(name) } : undefined;
  };

  const origins = new Map();
  for (const seg of segments) {
    if (seg.kind !== 'Var') continue;
    const origin = resolve(seg.name, 0);
    if (origin !== undefined) origins.set(seg.name, origin);
  }
  return origins;
}
