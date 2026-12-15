// L033-recursion: terms, values and body bindings for the recursion stage (see
// ../recursion.js): the text of a term or ref, the constant values a term can hold, and the
// bindings ahead of a ref that narrow its variable terms.

import { textOf } from '../../core/text.js';
import {
  arrayOf, isNumber, objectOf, RegoObject, RegoSet, setOf,
} from '../../core/value.js';

export const IDENT = /^[A-Za-z_][A-Za-z0-9_]*$/;
export const isWildcard = (name) => name === '_' || name.startsWith('_$');
export const MAX_EXPANSION = 64;

// A term as an error writes it: its source text, a wildcard as `_`.
export function termText(term) {
  if (term.kind === 'Var') return isWildcard(term.name) ? '_' : (term.text ?? term.name);
  if (term.kind === 'Scalar') return textOf(term.value);
  if (term.kind === 'Ref') {
    const head = term.head.kind === 'Var' ? term.head.name : termText(term.head);
    return head + term.path.map((seg) => (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT.test(seg.value)
      ? `.${seg.value}`
      : `[${termText(seg)}]`)).join('');
  }
  return term.text ?? '';
}

// A ref given by its segment terms (past the `data` head), as OPA writes it.
export function refText(segs) {
  let out = 'data';
  for (const seg of segs) {
    if (seg.kind === 'Scalar' && typeof seg.value === 'string' && IDENT.test(seg.value)) out += `.${seg.value}`;
    else if (seg.kind === 'Scalar') out += `[${textOf(seg.value)}]`;
    else out += `[${termText(seg)}]`;
  }
  return out;
}

export const scalarSeg = (value) => ({ kind: 'Scalar', value, text: textOf(value) });

// The constant value of a term, or undefined when it is not constant.
export function constantValue(term) {
  switch (term.kind) {
    case 'Scalar': return term.value;
    case 'ArrayTerm': {
      const items = term.items.map(constantValue);
      return items.includes(undefined) ? undefined : arrayOf(items);
    }
    case 'SetTerm': {
      const items = term.items.map(constantValue);
      return items.includes(undefined) ? undefined : setOf(items);
    }
    case 'ObjectTerm': {
      const pairs = term.entries.map(([k, v]) => [constantValue(k), constantValue(v)]);
      return pairs.some(([k, v]) => k === undefined || v === undefined) ? undefined : objectOf(pairs);
    }
    default: return undefined;
  }
}

export const isCollection = (v) => Array.isArray(v) || (v !== null && typeof v === 'object' && !isNumber(v));

// The members of a constant collection: array or set elements, object values.
export function membersOf(value) {
  if (Array.isArray(value)) return value;
  if (value instanceof RegoSet) return value.values();
  if (value instanceof RegoObject) return value.entries().map(([, v]) => v);
  return null;
}

// The keys of a constant collection: array indices, set elements, object keys.
export function keysOf(value) {
  if (Array.isArray(value)) return value.map((_, i) => ({ text: String(i) }));
  if (value instanceof RegoSet) return value.values();
  if (value instanceof RegoObject) return value.keys();
  return null;
}

// value[key] as OPA's ast.Value Get reads it, or undefined.
function getMember(value, key) {
  if (Array.isArray(value)) {
    if (!isNumber(key) || !/^-?\d+$/.test(key.text)) return undefined;
    return value[Number(key.text)];
  }
  if (value instanceof RegoSet) return value.has(key) ? key : undefined;
  if (value instanceof RegoObject) return value.get(key);
  return undefined;
}

// The values a term can hold given the variables known ahead of it, or null when they cannot
// be resolved. An empty list means the term provably has no value.
export function termValues(term, known) {
  if (term.kind === 'Var') return known.get(term.name) ?? null;
  if (term.kind === 'Ref') {
    let values = termValues(term.head, known);
    if (values === null) return null;
    for (const seg of term.path) {
      const next = [];
      if (seg.kind === 'Scalar') {
        for (const value of values) {
          const member = getMember(value, seg.value);
          if (member !== undefined) next.push(member);
        }
      } else {
        for (const value of values) {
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
  const value = constantValue(term);
  return value === undefined ? null : [value];
}

// The variables a term mentions, by name.
export function varsIn(term, out = new Set()) {
  if (!term || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(term.name);
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) for (const item of value) varsIn(item, out);
    else if (value && typeof value === 'object') varsIn(value, out);
  }
  return out;
}

const callName = (call) => (call.target?.kind === 'builtin' ? call.target.name : call.fn?.head?.name);

// A body expression's equality operands, or null: `x := term`, `x = term`.
export function equalityOf(expr) {
  if (expr.kind !== 'Expr' || expr.negated || (expr.with?.length ?? 0) > 0) return null;
  const call = expr.term;
  if (call.kind !== 'Call' || call.args.length !== 2) return null;
  const name = callName(call);
  return name === 'assign' || name === 'eq' ? call.args : null;
}

// A membership expression's [keyVar, valueVar, domain], or null: `some x in xs`, `x in xs`,
// `some k, x in xs`, `k, x in xs`.
export function membershipOf(expr) {
  if (expr.negated || (expr.with?.length ?? 0) > 0) return null;
  if (expr.kind === 'SomeIn') return [expr.key, expr.value, expr.domain];
  if (expr.kind === 'Expr' && expr.term.kind === 'Call') {
    const call = expr.term;
    const name = callName(call);
    if (name === 'internal.member_2' && call.args.length === 2) return [null, call.args[0], call.args[1]];
    if (name === 'internal.member_3' && call.args.length === 3) return [call.args[0], call.args[1], call.args[2]];
  }
  return null;
}

// The bindings of a rule body that narrow a ref: each variable the body ahead of a ref binds
// to a finite set of constant values, in body order, first binding per variable. A binding
// whose own values are not known ahead of it does not count.
export function orderedBindings(body) {
  const bindings = [];
  const known = new Map();
  body.forEach((expr, index) => {
    const note = (varTerm, values) => {
      if (varTerm?.kind !== 'Var' || isWildcard(varTerm.name) || known.has(varTerm.name)) return;
      if (values === null) return;
      known.set(varTerm.name, values);
      bindings.push({ index, name: varTerm.name, values });
    };
    const eq = equalityOf(expr);
    if (eq !== null) {
      if (eq[0].kind === 'Var') note(eq[0], termValues(eq[1], known));
      if (eq[1].kind === 'Var') note(eq[1], termValues(eq[0], known));
      return;
    }
    const member = membershipOf(expr);
    if (member !== null) {
      const [keyVar, valueVar, domain] = member;
      const collections = termValues(domain, known);
      if (collections !== null) {
        const values = [];
        const keys = [];
        let ok = true;
        for (const collection of collections) {
          const members = membersOf(collection);
          const ks = keysOf(collection);
          if (members === null || ks === null) { ok = false; break; }
          values.push(...members);
          keys.push(...ks);
        }
        if (ok) {
          note(valueVar, values);
          note(keyVar, keys);
        }
      }
    }
  });
  return bindings;
}

export function knownBefore(bindings, index) {
  const known = new Map();
  for (const binding of bindings) {
    if (binding.index >= index) break;
    if (!known.has(binding.name)) known.set(binding.name, binding.values);
  }
  return known;
}

// Where a rule's variables get their values, for the origin note of a dynamic cause: the
// expressions ahead of index, then the head. Mirrors OPA's varOrigins.
