// L031-safety: Safety: bodies reordered so every variable is bound before use, rego_unsafe_var_error
// (DESIGN.md "Leaves" and "Compile stages"). It registers the `safety` stage: each body of the program
// (rules, else chains, the query, and nested every/and/or/comprehension bodies) is reordered by the
// greedy algorithm OPA uses -- repeatedly take the first remaining literal whose required variables are
// all bound, and add the variables it binds -- and a variable no literal can bind is reported unsafe.
// The core's own check in the `modules` stage refuses a body that merely needs reordering before this
// stage runs, so a review answers for that refusal: when the program is in fact safe once reordered,
// compilation goes on and this stage does the reordering; a truly unsafe program keeps the core's error.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';

import { literalProduced } from './safety/produced.js';
import { patternVars, setTree, termSafety, varsIn, varsInLiteral } from './safety/terms.js';

/** What a literal needs bound and binds, given `bound`. Inside `not`, nothing binds. */
function literalSafety(lit, bound) {
  const req = new Set();
  const prod = new Set();
  for (const m of lit.with ?? []) {
    const sub = termSafety(m.value, bound);
    for (const n of sub.req) req.add(n);
    for (const n of sub.prod) prod.add(n);
  }
  if (lit.negated) {
    for (const n of varsInLiteral({ ...lit, with: [] })) if (!bound.has(n)) req.add(n);
    return { req, prod };
  }
  if (lit.kind === 'Some') return { req, prod };
  if (lit.kind === 'SomeIn') {
    const sub = termSafety(lit.domain, bound);
    for (const n of sub.req) req.add(n);
    for (const n of sub.prod) prod.add(n);
    for (const n of literalProduced(lit)) prod.add(n);
    return { req, prod };
  }
  if (lit.kind === 'Every') {
    const domain = termSafety(lit.domain, bound);
    for (const n of domain.req) req.add(n);
    for (const n of domain.prod) prod.add(n);
    const inner = new Set([...bound, ...patternVars(lit.value)]);
    if (lit.key) for (const n of patternVars(lit.key)) inner.add(n);
    const sub = analyseBody(lit.body, inner);
    lit.body = sub.body;
    for (const n of sub.unsafe) if (!bound.has(n)) req.add(n);
    return { req, prod };
  }
  if (lit.kind === 'And' || lit.kind === 'Or') {
    const left = analyseBody(lit.left, bound);
    lit.left = left.body;
    const rightBound = lit.kind === 'And' ? new Set([...bound, ...left.bound]) : bound;
    const right = analyseBody(lit.right, rightBound);
    lit.right = right.body;
    for (const n of [...left.unsafe, ...right.unsafe]) if (!bound.has(n)) req.add(n);
    for (const n of literalProduced(lit)) prod.add(n);
    return { req, prod };
  }
  if (lit.kind === 'Expr') {
    const sub = termSafety(lit.term, bound);
    for (const n of sub.req) req.add(n);
    for (const n of sub.prod) prod.add(n);
  }
  return { req, prod };
}

/** Reorder comprehension bodies inside a term; captured variables count as bound there. */
function reorderComprehensions(term, bound) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const sub = analyseBody(term.body, new Set([...bound, ...varsIn(term)]));
    term.body = sub.body;
    return;
  }
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) {
      for (const item of value) {
        if (Array.isArray(item)) for (const part of item) reorderComprehensions(part, bound);
        else reorderComprehensions(item, bound);
      }
    } else if (value && typeof value === 'object' && value.kind) reorderComprehensions(value, bound);
  }
}

/**
 * A body reordered so every variable is bound before use, given the initially `bound` variables:
 * {body, bound (all bound at the end), unsafe (variables no literal can bind)}.
 */
function analyseBody(body, initial) {
  const bound = new Set(initial);
  const remaining = [...body];
  const out = [];
  // `some` declarations stay in front, in source order: they declare, they do not bind.
  for (let i = remaining.length - 1; i >= 0; i--) {
    if (remaining[i].kind === 'Some' && !remaining[i].negated) out.unshift(remaining.splice(i, 1)[0]);
  }
  while (remaining.length > 0) {
    const idx = remaining.findIndex((lit) => [...literalSafety(lit, bound).req].every((n) => bound.has(n)));
    if (idx === -1) break;
    const [lit] = remaining.splice(idx, 1);
    const { prod } = literalSafety(lit, bound);
    if (lit.kind === 'Expr') reorderComprehensions(lit.term, bound);
    for (const m of lit.with ?? []) reorderComprehensions(m.value, bound);
    out.push(lit);
    for (const n of prod) bound.add(n);
  }
  const unsafe = new Set();
  for (const lit of remaining) {
    for (const n of literalSafety(lit, bound).req) if (!bound.has(n)) unsafe.add(n);
    out.push(lit);
  }
  return { body: out, bound, unsafe };
}

/** Every unsafe variable of the program, reordering its bodies in place as a side effect. */
function analyseProgram(program) {
  setTree(program.tree);
  const unsafe = [];
  const visitRule = (rule) => {
    const initial = new Set();
    if (rule.args) for (const arg of rule.args) patternVars(arg, initial);
    const sub = analyseBody(rule.body, initial);
    rule.body = sub.body;
    for (const n of sub.unsafe) unsafe.push(n);
    const head = new Set();
    for (const seg of rule.ref.path) varsIn(seg, head);
    if (rule.key) varsIn(rule.key, head);
    if (rule.value) varsIn(rule.value, head);
    for (const n of head) if (!sub.bound.has(n)) unsafe.push(n);
    if (rule.else) visitRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) visitRule(rule);
  const query = analyseBody(program.query, new Set());
  program.query = query.body;
  for (const n of query.unsafe) unsafe.push(n);
  return [...new Set(unsafe)];
}

/** checkSafety(program): the `safety` stage: each body reordered, the unsafe variables reported. */
export function checkSafety(program) {
  const unsafe = analyseProgram(program);
  if (unsafe.length > 0) {
    throw compileErrors(unsafe.map((name) => ({ code: CODES.unsafeVar, message: `var ${name} is unsafe` })));
  }
}

defineStage('safety', checkSafety);

// The core's check in the `modules` stage runs in source order and refuses a body that only needs
// reordering. When this leaf's analysis finds the program safe, compilation goes on (the `safety`
// stage reorders); a truly unsafe program keeps the core's refusal.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  return analyseProgram(program).length === 0;
});
