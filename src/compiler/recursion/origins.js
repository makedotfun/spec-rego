// Narrowing and error causes of the recursion stage (L033-recursion), after OPA v1.23.0's
// graph building in v1/ast/compile.go: a variable the body ahead of a ref binds to a finite
// set of constant values narrows the ref to those values, so `some root in ["foo", "bar"]`
// before `data[root].r` does not depend on every rule under data. Only bindings ahead of the
// ref count, and only the first binding of a variable. When a cycle closes only through such
// a variable term, the cause names the ref, the values its terms need, and where a term gets
// its value when that is known.

import { catalogueEntry } from '../../core/catalogue.js';
import { constantValue, memberAt, membersOf, segmentOf } from './terms.js';

/** The most concrete refs one ref is narrowed into; past it the term stays dynamic. */
const MAX_EXPANSION = 64;

/** The builtin a call term calls, or null: its resolved target, else its written name. */
function builtinOf(term) {
  if (!term || term.kind !== 'Call') return null;
  if (term.target?.kind === 'builtin') return term.target.name;
  if (term.target) return null;
  const fn = term.fn;
  if (!fn || fn.kind !== 'Ref' || fn.head.kind !== 'Var') return null;
  const parts = [fn.head.name];
  for (const seg of fn.path) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  const name = parts.join('.');
  return catalogueEntry(name) === undefined ? null : name;
}

const isEquality = (lit) => lit.kind === 'Expr' && !lit.negated && (lit.with ?? []).length === 0
  && (builtinOf(lit.term) === 'eq' || builtinOf(lit.term) === 'assign') && lit.term.args.length === 2;

/**
 * The constant values the term `node` can take under the known variable values `known`
 * (a Map of name to values), or undefined when they cannot be resolved. An empty array is
 * a resolved answer: the term provably has no value.
 */
function termValues(node, known) {
  if (!node || typeof node !== 'object') return undefined;
  if (node.kind === 'Var') return known.get(node.name);
  if (node.kind === 'Ref') return refValues(node, known);
  const value = constantValue(node);
  return value === undefined ? undefined : [value];
}

// A ref read by indexing its base one segment at a time: a ground segment selects one
// member of each base value, any other segment selects them all.
function refValues(node, known) {
  let values = termValues(node.head, known);
  if (values === undefined) return undefined;
  for (const seg of node.path) {
    const key = constantValue(seg);
    const next = [];
    for (const value of values) {
      if (key !== undefined) {
        const member = memberAt(value, key);
        if (member !== undefined) next.push(member);
      } else {
        const members = membersOf(value);
        if (members === null) return undefined;
        next.push(...members);
      }
    }
    if (next.length > MAX_EXPANSION) return undefined;
    values = next;
  }
  return values;
}

// The variable a body literal binds to a finite set of constant values, if it does:
// an equality with a variable on one side, or a `some x in xs` over a known collection.
function literalBinding(lit, known) {
  if (isEquality(lit)) {
    const [lhs, rhs] = lit.term.args;
    if (lhs.kind === 'Var') {
      const values = termValues(rhs, known);
      if (values !== undefined) return { name: lhs.name, values };
    }
    if (rhs.kind === 'Var') {
      const values = termValues(lhs, known);
      if (values !== undefined) return { name: rhs.name, values };
    }
    return null;
  }
  if (lit.kind === 'SomeIn' && !lit.negated && (lit.with ?? []).length === 0 && lit.value.kind === 'Var') {
    const domains = termValues(lit.domain, known);
    if (domains === undefined) return null;
    const values = [];
    for (const domain of domains) {
      const members = membersOf(domain);
      if (members === null) return null;
      values.push(...members);
    }
    if (values.length > MAX_EXPANSION) return null;
    return { name: lit.value.name, values };
  }
  return null;
}

/**
 * The variables the top-level `body` binds to finite constant values, in body order, the
 * first binding of each variable only. A binding counts only when what it reads is already
 * known ahead of it, so a chain that reads backwards is not followed.
 */
export function orderedBindings(body) {
  const bindings = [];
  const known = new Map();
  body.forEach((lit, index) => {
    const binding = literalBinding(lit, known);
    if (binding === null || known.has(binding.name)) return;
    known.set(binding.name, binding.values);
    bindings.push({ index, ...binding });
  });
  return bindings;
}

/** The known variable values from the bindings ahead of the body literal at `index`. */
export function knownBefore(bindings, index) {
  const known = new Map();
  for (const binding of bindings) {
    if (binding.index >= index) break;
    known.set(binding.name, binding.values);
  }
  return known;
}

/**
 * The concrete refs the ref `segs` can resolve to, replacing each segment whose values are
 * known. A segment that cannot be resolved, or whose expansion would pass the limit, is
 * left dynamic, so the answer is never narrower than what the policy can reference.
 */
export function expandSegments(segs, known) {
  let expanded = [segs];
  for (let i = 1; i < segs.length; i += 1) {
    if (segs[i].kind === 'const') continue;
    const values = termValues(segs[i].node, known);
    if (values === undefined || values.length === 0) continue;
    if (expanded.length * values.length > MAX_EXPANSION) continue;
    const next = [];
    for (const prefix of expanded) {
      for (const value of values) {
        const copy = [...prefix];
        copy[i] = { kind: 'const', value, node: segs[i].node };
        next.push(copy);
      }
    }
    expanded = next;
  }
  return expanded;
}

// Where the variables of a rule get their values, for a cause's notes: from the rule's
// head, or from the body literals ahead of the ref. `entry` is the rule's graph entry.
export function varOrigins(entry, at, segs, shadowed) {
  const body = entry.rule.body ?? [];
  const bindings = new Map();
  const outputs = new Map();
  const bind = (name, term) => {
    if (!bindings.has(name)) bindings.set(name, term);
  };
  for (const lit of body.slice(0, Math.min(at, body.length))) {
    collectOriginLiteral(lit, bind, outputs);
  }
  const head = headOrigins(entry);
  const resolve = (name, depth) => {
    if (depth > body.length) return undefined;
    if (outputs.has(name)) return { kind: 'builtin', builtin: outputs.get(name) };
    const term = bindings.get(name);
    if (term !== undefined) {
      if (term.kind === 'Var') return resolve(term.name, depth + 1);
      if (term.kind === 'Ref') {
        const origin = refOrigin(term, bindings);
        if (origin !== undefined) return origin;
      }
    }
    const kind = head.get(name);
    return kind === undefined ? undefined : { kind };
  };
  const origins = new Map();
  for (const seg of segs.slice(1)) {
    if (seg.kind !== 'var' || shadowed.has(seg.name) || origins.has(seg.name)) continue;
    const origin = resolve(seg.name, 0);
    if (origin !== undefined) origins.set(seg.name, origin);
  }
  return origins;
}

function collectOriginLiteral(lit, bind, outputs) {
  if (lit.negated || (lit.with ?? []).length > 0) return;
  if (isEquality(lit)) {
    const [lhs, rhs] = lit.term.args;
    if (lhs.kind === 'Var') bind(lhs.name, rhs);
    if (rhs.kind === 'Var') bind(rhs.name, lhs);
    for (const [side, other] of [[lhs, rhs], [rhs, lhs]]) {
      const builtin = side.kind === 'Var' ? builtinOf(other) : null;
      if (builtin !== null && other.args.length === catalogueEntry(builtin).arity) {
        outputs.set(side.name, builtin);
      }
    }
    return;
  }
  if (lit.kind === 'SomeIn' && lit.value.kind === 'Var') {
    const wild = { kind: 'Var', name: '_$origin', text: '_' };
    const term = lit.domain.kind === 'Ref'
      ? { ...lit.domain, path: [...lit.domain.path, wild] }
      : { kind: 'Ref', text: '', head: lit.domain, path: [wild] };
    bind(lit.value.name, term);
    return;
  }
  if (lit.kind === 'Expr') {
    const builtin = builtinOf(lit.term);
    if (builtin === null) return;
    const args = lit.term.args;
    if (args.length === catalogueEntry(builtin).arity + 1 && args[args.length - 1].kind === 'Var') {
      outputs.set(args[args.length - 1].name, builtin);
    }
  }
}

function headOrigins(entry) {
  const head = new Map();
  for (const seg of entry.rule.ref.path) {
    if (seg.kind === 'Var') head.set(seg.name, 'headKey');
  }
  if (entry.rule.key?.kind === 'Var') head.set(entry.rule.key.name, 'headKey');
  for (const arg of entry.args ?? []) {
    if (arg.kind === 'Var') head.set(arg.name, 'headArg');
  }
  return head;
}

// The origin of a variable bound to the ref `node`: the input or the rule it reads, or the
// constant collection it ranges over.
function refOrigin(node, bindings) {
  const root = node.head.kind === 'Var' ? node.head.name : null;
  if (root === 'input' || root === 'data') {
    const segs = [{ kind: 'var', name: root, node: node.head }];
    for (const seg of node.path) {
      const desc = segmentOf(seg);
      if (desc.kind !== 'const') break;
      segs.push(desc);
    }
    return { kind: root === 'input' ? 'input' : 'rule', segs };
  }
  if (node.path.length === 1 && constantValue(node.path[0]) === undefined) {
    const collection = collectionValue(node.head, bindings);
    if (collection !== undefined) return { kind: 'collection', collection };
  }
  return undefined;
}

// The constant collection `term` is, directly or through a variable bound to one.
function collectionValue(term, bindings) {
  let current = term;
  for (let depth = 0; depth <= bindings.size; depth += 1) {
    if (current.kind !== 'Var') break;
    const next = bindings.get(current.name);
    if (next === undefined) return undefined;
    current = next;
  }
  const value = constantValue(current);
  return value !== undefined && membersOf(value) !== null ? value : undefined;
}

