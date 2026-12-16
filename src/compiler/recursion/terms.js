// Term helpers for the recursion stage: OPA's ref/term comparisons, constant values and the text an error shows.

import { KEYWORDS } from '../../core/syntax.js';
import { textOf } from '../../core/text.js';
import { arrayOf, equal, objectOf, setOf } from '../../core/value.js';

const IDENT = /^[a-zA-Z_][a-zA-Z0-9_]*$/;
const KEYWORD_SET = new Set(KEYWORDS);

/** Whether `term` is a constant value term (a scalar, or a ground collection). */
export function isGroundTerm(term) {
  if (term === null || term === undefined) return false;
  if (term.kind === 'Scalar') return true;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') return term.items.every(isGroundTerm);
  if (term.kind === 'ObjectTerm') return term.entries.every(([k, v]) => isGroundTerm(k) && isGroundTerm(v));
  return false;
}

/** The Rego value of a ground term, or {ok: false}. */
export function groundValue(term) {
  if (term.kind === 'Scalar') return { ok: true, value: term.value };
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    const vals = [];
    for (const item of term.items) {
      const got = groundValue(item);
      if (!got.ok) return { ok: false };
      vals.push(got.value);
    }
    return { ok: true, value: term.kind === 'ArrayTerm' ? arrayOf(vals) : setOf(vals) };
  }
  if (term.kind === 'ObjectTerm') {
    const pairs = [];
    for (const [k, v] of term.entries) {
      const gk = groundValue(k);
      const gv = groundValue(v);
      if (!gk.ok || !gv.ok) return { ok: false };
      pairs.push([gk.value, gv.value]);
    }
    return { ok: true, value: objectOf(pairs) };
  }
  return { ok: false };
}

export const constTerm = (value) => ({ kind: 'Scalar', value });

/** The terms of a normalized ref `ref`, from its head through its path. */
export function refTerms(ref) {
  return ref?.kind === 'Ref' ? [ref.head, ...ref.path] : [];
}

/** Whether `ref` is rooted at `data` (or the given root name). */
export function hasRoot(ref, name = 'data') {
  return ref?.kind === 'Ref' && ref.head.kind === 'Var' && ref.head.name === name;
}

/** The constant prefix OPA's Ref.ConstantPrefix keeps: the head, then constant terms up to the first dynamic one. */
export function constantPrefix(terms) {
  if (terms.length === 0) return [];
  const out = [terms[0]];
  for (let i = 1; i < terms.length; i += 1) {
    if (!isGroundTerm(terms[i])) break;
    out.push(terms[i]);
  }
  return out;
}

const sameList = (a, b, same) => a.length === b.length && a.every((x, i) => same(x, b[i]));

/** OPA ast.Term.Equal over normalized terms (variables compare by their rewritten identity). */
export function termEquals(a, b) {
  if (a === b) return true;
  if (a === null || b === null || a === undefined || b === undefined) return false;
  if (a.kind !== b.kind) return false;
  switch (a.kind) {
    case 'Scalar': return equal(a.value, b.value);
    case 'Var': return a.name === b.name;
    case 'Ref': return termEquals(a.head, b.head) && sameList(a.path, b.path, termEquals);
    case 'Call': return termEquals(a.fn, b.fn) && sameList(a.args, b.args, termEquals);
    case 'ArrayTerm':
    case 'SetTerm': return sameList(a.items, b.items, termEquals);
    case 'ObjectTerm':
      return sameList(a.entries, b.entries, ([k, v], [k2, v2]) => termEquals(k, k2) && termEquals(v, v2));
    case 'Template':
      return sameList(a.parts, b.parts, (x, y) => (typeof x === 'string' ? x === y : termEquals(x, y)));
    default: return false;
  }
}

/** The text of a normalized term as OPA's ast.Term String writes it. */
export function termString(term) {
  if (term === null || term === undefined) return '';
  switch (term.kind) {
    case 'Scalar': return textOf(term.value);
    case 'Var': return term.text ?? term.name;
    case 'Ref': return refString(term);
    case 'Call': return `${termString(term.fn)}(${term.args.map(termString).join(', ')})`;
    case 'ArrayTerm': return `[${term.items.map(termString).join(', ')}]`;
    case 'SetTerm': return term.items.length === 0 ? 'set()' : `{${term.items.map(termString).join(', ')}}`;
    case 'ObjectTerm':
      return `{${term.entries.map(([k, v]) => `${termString(k)}: ${termString(v)}`).join(', ')}}`;
    case 'Template': return `$"${term.parts.map((p) => (typeof p === 'string' ? p : `{${termString(p)}}`)).join('')}"`;
    default: return term.text ?? term.kind ?? '';
  }
}

/** The text of a normalized ref as OPA's ast.Ref.String writes it. */
export function refString(ref) {
  const terms = refTerms(ref);
  if (terms.length === 0) return '';
  let out = termString(terms[0]);
  for (let i = 1; i < terms.length; i += 1) {
    const seg = terms[i];
    if (seg.kind === 'Scalar' && typeof seg.value === 'string'
      && IDENT.test(seg.value) && !KEYWORD_SET.has(seg.value)) out += `.${seg.value}`;
    else out += `[${termString(seg)}]`;
  }
  return out;
}
