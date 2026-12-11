// The types stage at program level (L035-type-check): the rules' type errors in
// OPA's order, then the query's.

import { checkBody, checkRule, makeContext } from './check.js';

function sortedErrors(errors) {
  return sortedErrorsSeq(errors).map(({ code, message }) => ({ code, message }));
}

function sortedErrorsSeq(errors) {
  const seen = new Set();
  const out = [];
  for (const e of [...errors].sort((a, b) => a.seq - b.seq || a.idx - b.idx)) {
    const key = `${e.seq}:${e.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ code: e.code, message: e.message, seq: e.seq });
    }
  }
  return out;
}

/** The rules' type errors with their source positions, for merging with the unused
 * declarations OPA reports in the same position order. */
export function checkTypesProgramSeq(program) {
  const cx = makeContext(program);
  for (const mod of cx.ordered) for (const rule of mod.rules) checkRule(rule, cx);
  return sortedErrorsSeq(cx.errors);
}

/**
 * The type errors of `program` in OPA's order: the rules' errors by source position, or,
 * when the rules are clean, the query's in the order found. `part` is 'rules', 'query' or
 * 'all' (the default).
 */
export function checkTypesProgram(program, part = 'all') {
  const cx = makeContext(program);
  if (part !== 'query') {
    for (const mod of cx.ordered) for (const rule of mod.rules) checkRule(rule, cx);
    if (cx.errors.length > 0 || part === 'rules') return sortedErrors(cx.errors);
  }
  cx.inQuery = true;
  checkBody(program.query, new Map(), [], cx);
  const seen = new Set();
  const out = [];
  for (const e of cx.errors) {
    const key = `${e.seq}:${e.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      out.push({ code: e.code, message: e.message });
    }
  }
  return out;
}