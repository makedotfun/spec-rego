// The classified outside occurrences of a comprehension's variables (see vars.js for the occurrence
// definition): OPA's captured set is not plain occurrence — a variable whose only outside occurrences are
// pattern variables of an array pattern of two or more items unified against a term holding the
// comprehension, bound by destructuring the comprehension's own value, and which the comprehension's body
// binds, is the comprehension's own (`[b, z] = [z | z = 1]` compiles; `[z] = [x | x = z]` and
// `x = [x | x = 1]` do not). Each site is `destructure` for that pattern position, `compr` for an
// occurrence inside another comprehension (with the chain holding it), `other` for everything else.

import { walk } from '../../core/ast-walk.js';
import { headTermsOf, isComprehension } from './kinds.js';

const ROOTS = new Set(['data', 'input']);
const LITERALS = new Set(['Expr', 'Some', 'SomeIn', 'Every', 'And', 'Or']);

function containsNode(root, target) {
  let found = false;
  walk([root], (node) => {
    if (node === target) found = true;
    return !found;
  });
  return found;
}

function recordSite(ctx, skip, out) {
  if (ctx.chain.length > 0) {
    out.push({ kind: 'compr', chain: ctx.chain });
    return;
  }
  if (ctx.decl) {
    out.push({ kind: 'decl' });
    return;
  }
  const side = ctx.eqSide;
  if (side && side.kind === 'ArrayTerm' && side.items.length >= 2 && containsNode(ctx.eqOpposite, skip)) {
    out.push({ kind: 'destructure' });
    return;
  }
  out.push({ kind: 'other' });
}

function siteRef(term, name, skip, ctx, out) {
  if (term.head.kind === 'Var') {
    if (term.head.name === name && !ROOTS.has(name)) recordSite(ctx, skip, out);
  } else siteTerm(term.head, name, skip, ctx, out);
  for (const seg of term.path) siteTerm(seg, name, skip, ctx, out);
}

function siteComposite(term, name, skip, ctx, out) {
  switch (term.kind) {
    case 'Call': {
      for (const seg of term.fn.path) siteTerm(seg, name, skip, ctx, out);
      const assign = term.target?.kind === 'builtin' && term.target.name === 'assign';
      term.args.forEach((arg, i) => siteTerm(arg, name, skip, assign && i === 0 ? { ...ctx, decl: true } : ctx, out));
      break;
    }
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) siteTerm(item, name, skip, ctx, out);
      break;
    case 'ObjectTerm':
      for (const [key, value] of term.entries) {
        siteTerm(key, name, skip, ctx, out);
        siteTerm(value, name, skip, ctx, out);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') siteTerm(part, name, skip, ctx, out);
      break;
    default:
      if (isComprehension(term)) {
        const inner = { eqSide: null, eqOpposite: null, chain: [...ctx.chain, term] };
        for (const head of headTermsOf(term)) siteTerm(head, name, skip, inner, out);
        siteBody(term.body, name, skip, inner, out);
      }
      break;
  }
}

function siteTerm(term, name, skip, ctx, out) {
  if (term === null || term === undefined || term === skip) return;
  if (term.kind === 'Var') {
    if (term.name === name) recordSite(ctx, skip, out);
  } else if (term.kind === 'Ref') siteRef(term, name, skip, ctx, out);
  else siteComposite(term, name, skip, ctx, out);
}

function siteBody(body, name, skip, ctx, out) {
  for (const literal of body) siteLiteral(literal, name, skip, ctx, out);
}

function siteLiteral(literal, name, skip, ctx, out) {
  const plain = { eqSide: null, eqOpposite: null, chain: ctx.chain };
  for (const modifier of literal.with ?? []) siteTerm(modifier.value, name, skip, plain, out);
  switch (literal.kind) {
    case 'Expr': {
      const term = literal.term;
      if (term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'eq' && term.args.length === 2) {
        siteTerm(term.args[0], name, skip, { ...ctx, eqSide: term.args[0], eqOpposite: term.args[1] }, out);
        siteTerm(term.args[1], name, skip, { ...ctx, eqSide: term.args[1], eqOpposite: term.args[0] }, out);
      } else siteTerm(term, name, skip, plain, out);
      break;
    }
    case 'Some':
      for (const v of literal.vars) if (v.name === name) recordSite(plain, skip, out);
      break;
    case 'SomeIn':
      siteTerm(literal.domain, name, skip, plain, out);
      if (literal.key) siteTerm(literal.key, name, skip, plain, out);
      siteTerm(literal.value, name, skip, plain, out);
      break;
    case 'Every':
      siteTerm(literal.domain, name, skip, plain, out);
      break;
    case 'And':
    case 'Or':
      siteBody(literal.left, name, skip, ctx, out);
      siteBody(literal.right, name, skip, ctx, out);
      break;
    default:
      break;
  }
}

/** The classified outside occurrences of `name` in `scopeNodes`, the comprehension `skip` contributing none. */
export function occurrenceSites(scopeNodes, skip, name) {
  const out = [];
  const ctx = { eqSide: null, eqOpposite: null, chain: [] };
  for (const node of scopeNodes) {
    if (node === null || node === undefined) continue;
    if (LITERALS.has(node.kind)) siteLiteral(node, name, skip, ctx, out);
    else siteTerm(node, name, skip, ctx, out);
  }
  return out;
}

