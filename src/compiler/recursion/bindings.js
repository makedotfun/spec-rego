// What a rule body proves about its variables, for L033-recursion: the finite constant values a variable
// ranges over ahead of a ref (OPA's orderedVarBindings, which narrows a variable ref segment to the rules
// it can select), and where a variable's value comes from (OPA's varOrigins, which a may-be-recursion
// error quotes). Only the top-level body is read, and only bindings ahead of the ref count.

import { catalogueEntry } from '../../core/catalogue.js';
import { isArray, isObject, isSet, typeName } from '../../core/value.js';
import { constantValue } from './terms.js';

/** The most concrete refs one ref is narrowed into, and the most values one binding resolves to. */
export const MAX_EXPANSION = 64;

/** Every member of a constant collection: array or set elements, object values; null for anything else. */
export function valueMembers(value) {
  if (isArray(value)) return [...value];
  if (isSet(value)) return [...value.values()];
  if (isObject(value)) return value.entries().map(([, v]) => v);
  return null;
}

function memberAt(value, key) {
  if (isArray(value)) {
    const i = typeName(key) === 'number' ? Number(key.text) : NaN;
    return Number.isInteger(i) && i >= 0 && i < value.length ? value[i] : undefined;
  }
  if (isSet(value)) return value.has(key) ? key : undefined;
  if (isObject(value)) return value.get(key);
  return undefined;
}

// The constant values a term can take given the variables known so far, or null when they cannot be
// resolved. An empty list is a term that provably takes no value.
function termValues(term, known) {
  if (term.kind === 'Var') return known.get(term.name) ?? null;
  if (term.kind === 'Ref') return refValues(term, known);
  const value = constantValue(term);
  return value === undefined ? null : [value];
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

// The equality a literal is, as [lhs, rhs] terms, or null. An `=` and a `:=` are both Calls in this AST;
// a plain `in` is not an equality here, as OPA does not narrow through it.
function equalityOf(lit) {
  if (lit.kind !== 'Expr' || lit.negated || (lit.with?.length ?? 0) > 0) return null;
  const term = lit.term;
  if (term.kind !== 'Call' || term.target?.kind !== 'builtin') return null;
  if (term.target.name === 'eq' || term.target.name === 'assign') return [term.args[0], term.args[1]];
  return null;
}

// The binding a `some x in xs` literal is: x ranges over the members of xs. OPA rewrites it to the
// equality `xs[_] = x`, so it narrows and explains like one.
function someInBinding(lit, known) {
  if (lit.kind !== 'SomeIn' || lit.negated || (lit.with?.length ?? 0) > 0) return null;
  if (lit.value.kind !== 'Var') return null;
  const domains = termValues(lit.domain, known);
  if (domains === null) return null;
  const values = [];
  for (const domain of domains) {
    const members = valueMembers(domain);
    if (members === null) return null;
    values.push(...members);
  }
  if (values.length > MAX_EXPANSION) return null;
  return { name: lit.value.name, values };
}

/**
 * The variables a body binds to a finite set of constant values, in body order: [{index, name, values}].
 * Only the first binding per variable counts, and a binding counts only if what it reads is bound ahead
 * of it, so a chain that reads backwards is not followed.
 */
export function orderedVarBindings(body) {
  const bindings = [];
  const known = new Map();
  body.forEach((lit, index) => {
    let binding = someInBinding(lit, known);
    if (binding === null) {
      const eq = equalityOf(lit);
      if (eq !== null) {
        const [lhs, rhs] = eq;
        if (lhs.kind === 'Var') {
          const values = termValues(rhs, known);
          if (values !== null) binding = { name: lhs.name, values };
        }
        if (binding === null && rhs.kind === 'Var') {
          const values = termValues(lhs, known);
          if (values !== null) binding = { name: rhs.name, values };
        }
      }
    }
    if (binding !== null && !known.has(binding.name)) {
      known.set(binding.name, binding.values);
      bindings.push({ index, ...binding });
    }
  });
  return bindings;
}

/** The known values of the variables bound ahead of the body literal at `index`, as a Map. */
export function knownBefore(bindings, index) {
  const known = new Map();
  for (const b of bindings) {
    if (b.index >= index) break;
    known.set(b.name, b.values);
  }
  return known;
}

/**
 * The concrete segment lists a ref path can resolve to, replacing each variable segment whose values are
 * known. A segment that cannot be resolved, or whose expansion would pass the cap, is left as it is, so
 * the result is never narrower than what the policy can reference and never empty.
 */
export function expandPath(path, known) {
  let expanded = [path];
  path.forEach((seg, i) => {
    if (seg.kind === 'Scalar') return;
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

// Where a variable gets its value, for the note on a may-be-recursion cause. The bindings and builtin
// outputs of the literals ahead of `index`, then the rule head.
function originContext(rule, index) {
  const bindings = new Map();
  const outputs = new Map();
  const bind = (name, term) => {
    if (!bindings.has(name)) bindings.set(name, term);
  };
  rule.body.slice(0, index).forEach((lit) => {
    if (lit.negated || (lit.with?.length ?? 0) > 0) return;
    const eq = equalityOf(lit);
    if (eq !== null) {
      if (eq[0].kind === 'Var') bind(eq[0].name, eq[1]);
      if (eq[1].kind === 'Var') bind(eq[1].name, eq[0]);
      return;
    }
    if (lit.kind === 'SomeIn' && lit.value.kind === 'Var') {
      bind(lit.value.name, { kind: 'Ref', text: '', head: lit.domain, path: [{ kind: 'Var', name: '_$some', text: '_' }] });
      return;
    }
    if (lit.kind === 'Expr' && lit.term.kind === 'Call' && lit.term.target?.kind === 'builtin') {
      const entry = catalogueEntry(lit.term.target.name);
      const args = lit.term.args;
      if (entry !== undefined && args.length === entry.arity + 1 && args[args.length - 1].kind === 'Var') {
        outputs.set(args[args.length - 1].name, lit.term.target.name);
      }
    }
  });
  const head = new Map();
  for (const seg of rule.ref.path) if (seg.kind === 'Var') head.set(seg.name, 'headKey');
  if (rule.key?.kind === 'Var') head.set(rule.key.name, 'headKey');
  for (const arg of rule.args ?? []) if (arg.kind === 'Var') head.set(arg.name, 'headArg');
  return { bindings, outputs, head, depthCap: rule.body.length };
}

function constantPrefix(ref) {
  const path = [];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    path.push(seg.value);
  }
  return path;
}

function collectionOrigin(term, ctx, depth) {
  let current = term;
  for (let d = depth; d <= ctx.bindings.size; d++) {
    if (current.kind !== 'Var') break;
    const bound = ctx.bindings.get(current.name);
    if (bound === undefined) return null;
    current = bound;
  }
  const value = constantValue(current);
  return value !== undefined && valueMembers(value) !== null ? value : null;
}

function resolveOrigin(name, ctx, depth) {
  if (depth > ctx.depthCap) return null;
  if (ctx.outputs.has(name)) return { kind: 'builtin', builtin: ctx.outputs.get(name) };
  const term = ctx.bindings.get(name);
  if (term !== undefined) {
    if (term.kind === 'Var') return resolveOrigin(term.name, ctx, depth + 1);
    if (term.kind === 'Call' && term.target?.kind === 'builtin') {
      return { kind: 'builtin', builtin: term.target.name };
    }
    if (term.kind === 'Ref' && term.head.kind === 'Var') {
      if (term.head.name === 'input') return { kind: 'input', path: constantPrefix(term) };
      if (term.head.name === 'data') return { kind: 'rule', path: constantPrefix(term) };
      if (term.path.length === 1 && term.path[0].kind !== 'Scalar') {
        const collection = collectionOrigin(term.head, ctx, depth);
        if (collection !== null) return { kind: 'collection', collection };
      }
    }
    if (term.kind === 'Ref' && term.path.length === 1 && term.path[0].kind !== 'Scalar') {
      const collection = collectionOrigin(term.head, ctx, depth);
      if (collection !== null) return { kind: 'collection', collection };
    }
  }
  const headKind = ctx.head.get(name);
  return headKind === undefined ? null : { kind: headKind };
}

/** Where each variable segment of `path` gets its value: a Map from name to origin, for those known. */
export function varOrigins(rule, index, path) {
  const ctx = originContext(rule, index);
  const origins = new Map();
  for (const seg of path) {
    if (seg.kind === 'Var' && !origins.has(seg.name)) {
      const origin = resolveOrigin(seg.name, ctx, 0);
      if (origin !== null) origins.set(seg.name, origin);
    }
  }
  return origins;
}

/** Whether the builtin `name`'s declared result type admits the scalar `value`. What cannot be told is admitted. */
export function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  if (entry === undefined) return true;
  const tpe = typeName(value);
  if (!['null', 'boolean', 'number', 'string'].includes(tpe)) return true;
  const result = entry.declText.slice(entry.declText.indexOf('=>') + 2).trim();
  const members = result.startsWith('any<') && result.endsWith('>')
    ? splitTopLevel(result.slice(4, -1))
    : [result];
  return members.some((member) => {
    const base = member.trim().split(/[<[]/)[0].trim();
    return base === 'any' || base === tpe;
  });
}

function splitTopLevel(text) {
  const parts = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (ch === '<' || ch === '[' || ch === '(') depth++;
    else if (ch === '>' || ch === ']' || ch === ')') depth--;
    else if (ch === ',' && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}
