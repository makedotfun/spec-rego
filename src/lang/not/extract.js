// L021-not: OPA's compiler extracts the refs and calls nested inside a negated expression's terms (and
// the call of an output-argument form) into expressions of their own before the negation: an undefined
// nested ref leaves the negation undefined, where a ref that is a direct term of the expression stays
// inside and its undefinedness makes the negation hold. Extraction evaluates those nested parts first,
// binding each to a fresh variable the rewritten expression reads.

import { treeNodeAt } from '../../compiler/modules.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, RegoError } from '../../core/errors.js';
import { evaluate } from '../../core/eval.js';
import { equal } from '../../core/value.js';

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalBuiltin || err.code === CODES.evalType);

let extractCounter = 0;

export function callArity(node, env) {
  if (node.target === null) return null;
  if (node.target.kind === 'builtin') return catalogueEntry(node.target.name)?.arity ?? null;
  const ruleSet = treeNodeAt(env.ctx.program.tree, node.target.path)?.rules;
  if (!ruleSet) return null;
  return ruleSet.rules[0]?.args?.length ?? ruleSet.default?.args?.length ?? 0;
}

function freshVar(env, value) {
  extractCounter += 1;
  const name = `_$n${extractCounter}`;
  return [{ kind: 'Var', name, text: name }, env.bind(name, value)];
}

export function firstValue(term, env) {
  try {
    for (const [value, e] of evaluate(term, env)) return [value, e];
  } catch (err) {
    if (!isBuiltinError(err) || env.ctx.strict) throw err;
  }
  return null;
}

function extractParts(parts, env) {
  const out = [];
  let cur = env;
  for (const part of parts) {
    const sub = extractTerm(part, cur, false);
    if (sub === null) return null;
    out.push(sub[0]);
    cur = sub[1];
  }
  return [out, cur];
}

function extractCall(node, env) {
  const arity = callArity(node, env);
  const hasOut = arity !== null && node.args.length === arity + 1;
  const inputs = hasOut ? node.args.slice(0, arity) : node.args;
  const rewritten = extractParts(inputs, env);
  if (rewritten === null) return null;
  const got = firstValue({ ...node, args: rewritten[0] }, rewritten[1]);
  if (got === null) return null;
  if (!hasOut) return freshVar(got[1], got[0]);
  const out = extractTerm(node.args[arity], got[1], false);
  if (out === null) return null;
  const outVal = firstValue(out[0], out[1]);
  if (outVal === null) return null;
  return freshVar(outVal[1], equal(got[0], outVal[0]));
}

function extractTerm(term, env, direct) {
  switch (term.kind) {
    case 'Ref': return direct ? [term, env] : (() => {
      const got = firstValue(term, env);
      return got === null ? null : freshVar(got[1], got[0]);
    })();
    case 'Call': return extractCall(term, env);
    case 'ArrayTerm':
    case 'SetTerm': {
      const parts = extractParts(term.items, env);
      return parts === null ? null : [{ ...term, items: parts[0] }, parts[1]];
    }
    case 'ObjectTerm': {
      const parts = extractParts(term.entries.flat(), env);
      if (parts === null) return null;
      const entries = [];
      for (let i = 0; i < parts[0].length; i += 2) entries.push([parts[0][i], parts[0][i + 1]]);
      return [{ ...term, entries }, parts[1]];
    }
    case 'Template': {
      const terms = term.parts.filter((part) => typeof part !== 'string');
      const parts = extractParts(terms, env);
      if (parts === null) return null;
      let at = 0;
      const rebuilt = term.parts.map((part) => (typeof part === 'string' ? part : parts[0][at++]));
      return [{ ...term, parts: rebuilt }, parts[1]];
    }
    default: return [term, env];
  }
}

// The literal a negation runs after extraction, with the env the extractions bound; null when an
// extracted part is undefined. An output-argument call becomes the call's value unified with its
// output argument, the call itself extracted.
export function extractLiteral(lit, env) {
  if (lit.kind !== 'Expr') return [lit, env];
  const term = lit.term;
  if (term.kind !== 'Call') {
    const sub = extractTerm(term, env, true);
    return sub === null ? null : [{ ...lit, term: sub[0] }, sub[1]];
  }
  const arity = callArity(term, env);
  const hasOut = arity !== null && term.args.length === arity + 1
    && !(term.target?.kind === 'builtin' && (term.target.name === 'eq' || term.target.name === 'assign'));
  const inputs = hasOut ? term.args.slice(0, arity) : term.args;
  // A ref that is a direct argument of `eq` or `equal` stays inside the negation; a ref argument of
  // any other call is extracted with the nested parts.
  const directArgs = term.target?.kind === 'builtin' && (term.target.name === 'eq' || term.target.name === 'equal');
  const parts = [];
  let cur = env;
  for (const arg of inputs) {
    const sub = extractTerm(arg, cur, directArgs);
    if (sub === null) return null;
    parts.push(sub[0]);
    cur = sub[1];
  }
  if (!hasOut) return [{ ...lit, term: { ...term, args: parts } }, cur];
  const got = firstValue({ ...term, args: parts }, cur);
  if (got === null) return null;
  const out = extractTerm(term.args[arity], got[1], true);
  if (out === null) return null;
  const [fresh, env2] = freshVar(out[1], got[0]);
  const eq = { kind: 'Call', target: { kind: 'builtin', name: 'eq' }, args: [fresh, out[0]], infix: 'eq' };
  return [{ ...lit, term: eq }, env2];
}

