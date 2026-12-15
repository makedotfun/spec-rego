// L033-recursion: where a variable gets its value, for the origin note of a dynamic
// recursion cause (see ../recursion.js), mirroring OPA's varOrigins.

import { catalogueEntry } from '../../core/catalogue.js';
import { textOf } from '../../core/text.js';
import { isNumber } from '../../core/value.js';
import {
  constantValue, equalityOf, IDENT, isCollection, membershipOf, refText,
} from './values.js';

// The origin of a ref term rooted at input or data, by its ground prefix.
function refOrigin(root, path) {
  const prefix = [];
  for (const seg of path) {
    if (seg.kind !== 'Scalar') break;
    prefix.push(seg);
  }
  if (root === 'data') return { kind: 'rule', ref: refText(prefix) };
  const tail = prefix.map((seg) => (typeof seg.value === 'string' && IDENT.test(seg.value)
    ? `.${seg.value}`
    : `[${textOf(seg.value)}]`)).join('');
  return { kind: 'input', ref: `input${tail}` };
}

// The origin of a bound term that is a ref: an input or rule prefix, or a member of a
// constant collection.
function termOrigin(term, collectionValue, depth) {
  const root = term.head.kind === 'Var' ? term.head.name : null;
  if (root === 'input' || root === 'data') return refOrigin(root, term.path);
  if (term.path.length !== 1 || term.path[0].kind === 'Scalar') return null;
  if (term.head.kind === 'Ref') {
    const rootName = term.head.head?.name;
    if (rootName === 'input' || rootName === 'data') return refOrigin(rootName, term.head.path);
  }
  const collection = collectionValue(term.head, depth);
  return collection === undefined ? null : { kind: 'collection', collection };
}

export function varOrigins(rule, body, index) {
  const bindings = new Map();
  const noteBinding = (varTerm, term) => {
    if (varTerm?.kind === 'Var' && !bindings.has(varTerm.name)) bindings.set(varTerm.name, term);
  };
  body.slice(0, index).forEach((expr) => {
    if (expr.negated || (expr.with?.length ?? 0) > 0) return;
    const eq = equalityOf(expr);
    if (eq !== null) {
      noteBinding(eq[0], eq[1]);
      noteBinding(eq[1], eq[0]);
      return;
    }
    const member = membershipOf(expr);
    if (member !== null) {
      const [keyVar, valueVar, domain] = member;
      const indexTerm = { kind: 'Var', name: '_', text: '_' };
      noteBinding(valueVar, { kind: 'Ref', head: domain, path: [indexTerm], text: '' });
      noteBinding(keyVar, { kind: 'Ref', head: domain, path: [indexTerm], text: '' });
    }
  });

  const head = new Map();
  for (const seg of rule.ref.path) if (seg.kind === 'Var') head.set(seg.name, 'key');
  if (rule.key?.kind === 'Var') head.set(rule.key.name, 'key');
  for (const arg of rule.args ?? []) if (arg.kind === 'Var') head.set(arg.name, 'arg');

  const collectionValue = (term, depth) => {
    let cur = term;
    for (let d = depth; d <= bindings.size; d += 1) {
      if (cur.kind !== 'Var') break;
      if (!bindings.has(cur.name)) return undefined;
      cur = bindings.get(cur.name);
    }
    const value = constantValue(cur);
    return value !== undefined && isCollection(value) ? value : undefined;
  };

  const resolve = (name, depth) => {
    if (depth > body.length) return null;
    if (bindings.has(name)) {
      const term = bindings.get(name);
      if (term.kind === 'Var') return resolve(term.name, depth + 1);
      if (term.kind === 'Call') {
        const builtin = term.target?.kind === 'builtin' ? term.target.name : null;
        if (builtin !== null && catalogueEntry(builtin) !== undefined) return { kind: 'builtin', builtin };
        return null;
      }
      if (term.kind === 'Ref') {
        const origin = termOrigin(term, collectionValue, depth);
        if (origin !== null) return origin;
      }
    }
    if (head.has(name)) return { kind: head.get(name) };
    return null;
  };

  return resolve;
}

// Whether a builtin's declared result type admits a scalar value.
export function builtinMayReturn(name, value) {
  const entry = catalogueEntry(name);
  if (entry === undefined) return true;
  const decl = entry.declText;
  const result = decl?.split('=>')[1]?.trim();
  if (!result || result === 'any') return true;
  const type = value === null ? 'null' : isNumber(value) ? 'number' : typeof value;
  return result.includes(type) || result.includes('any');
}

