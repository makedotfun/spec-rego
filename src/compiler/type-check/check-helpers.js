// The types stage (L035-type-check): every rule body and the query type-checked, with rule
// and function result types inferred from the rules themselves. Errors are collected across
// all rules and reported in OPA's order: module errors by source position (a node's start:
// a call's function, an infix call's left operand, a ref's head), the query's in the order
// they are found. Rules are checked before the query, as OPA compiles the modules first.


import { ANY, deref, unionOf } from './types.js';
import { elemType, keyType } from './decl.js';
import { refText, termText } from './text.js';

function firstPatternVarNode(term) {
  if (!term || typeof term !== 'object') return null;
  if (term.kind === 'Var') return term;
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) {
      const found = firstPatternVarNode(item);
      if (found) return found;
    }
  }
  if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      const found = firstPatternVarNode(k) ?? firstPatternVarNode(v);
      if (found) return found;
    }
  }
  return null;
}

export function someInSuffix(lit, cx) {
  if (lit.key) return `[${lit.key.kind === 'Var' ? lit.key.name : termText(lit.key)}]`;
  const node = firstPatternVarNode(lit.value);
  const index = cx.inQuery ? cx.queryLocalIndex : cx.localIndex;
  const idx = node === null ? 0 : (index.get(node) ?? 0);
  return `[__local${cx.inQuery ? 'q' : ''}${idx}__]`;
}

// A some-in's element and key types: a scalar domain (but for a scalar literal, which
// OPA accepts) is an undefined ref of the rewritten domain ref.
export function someInDomainTypes(lit, dom, suffix, domainFailed, cx) {
  if (lit.domain.kind === 'Scalar') return { elem: ANY, keyT: ANY };
  const base = deref(dom);
  const members = base.t === 'union' ? base.of : [base];
  const iterable = members.filter((m) => ['array', 'set', 'object', 'any', 'var'].includes(deref(m).t));
  if (iterable.length === 0) {
    if (!domainFailed) cx.record(lit.domain, `undefined ref: ${domainText(lit.domain)}${suffix}`);
    return { elem: ANY, keyT: ANY };
  }
  return { elem: unionOf(iterable.map(elemType)), keyT: unionOf(iterable.map(keyType)) };
}

function domainText(term) {
  return term.kind === 'Ref' ? refText(term) : termText(term);
}

// OPA's local-variable numbering: every local variable renamed in order of first
// appearance within its scope (a rule, an else, a comprehension, an every body), the
// modules' scopes in file order with one counter, the query's apart. The index is
// recorded per variable node, as one name in two scopes is two locals.
export function localIndices(program, ordered) {
  const moduleState = { counter: 0, index: new Map() };
  for (const mod of ordered) for (const rule of mod.rules) ruleVars(rule, moduleState);
  const queryState = { counter: 0, index: new Map() };
  bodyVars(program.query, new Map(), queryState);
  return { localIndex: moduleState.index, queryLocalIndex: queryState.index };
}

function ruleVars(rule, state) {
  const scope = new Map();
  for (const a of rule.args ?? []) termVars(a, scope, state);
  for (const s of rule.ref.path) termVars(s, scope, state);
  if (rule.key) termVars(rule.key, scope, state);
  if (rule.value) termVars(rule.value, scope, state);
  bodyVars(rule.body, scope, state);
  if (rule.else) ruleVars(rule.else, state);
}

function bodyVars(body, scope, state) {
  for (const lit of body) {
    if (lit.kind === 'Expr') termVars(lit.term, scope, state);
    else if (lit.kind === 'Some') for (const v of lit.vars) varIndex(v, scope, state);
    else if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      if (lit.key) termVars(lit.key, scope, state);
      termVars(lit.value, scope, state);
      termVars(lit.domain, scope, state);
      if (lit.kind === 'Every') bodyVars(lit.body, new Map(scope), state);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      bodyVars(lit.left, scope, state);
      bodyVars(lit.right, scope, state);
    }
    for (const m of lit.with ?? []) termVars(m.value, scope, state);
  }
}

function varIndex(node, scope, state) {
  if (node.name === 'data' || node.name === 'input') return;
  if (!scope.has(node.name)) scope.set(node.name, state.counter++);
  state.index.set(node, scope.get(node.name));
}

function comprTermVars(term, scope, state) {
  const inner = new Map(scope);
  if (term.kind === 'ObjectCompr') {
    termVars(term.key, inner, state);
    termVars(term.value, inner, state);
  } else termVars(term.term, inner, state);
  bodyVars(term.body, inner, state);
}

function callTermVars(term, scope, state) {
  if (term.fn.kind === 'Ref') for (const s of term.fn.path) termVars(s, scope, state);
  else termVars(term.fn, scope, state);
  for (const a of term.args) termVars(a, scope, state);
}

function termVars(term, scope, state) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Var':
      varIndex(term, scope, state);
      break;
    case 'Ref':
      termVars(term.head, scope, state);
      for (const s of term.path) termVars(s, scope, state);
      break;
    case 'Call':
      callTermVars(term, scope, state);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) termVars(item, scope, state);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        termVars(k, scope, state);
        termVars(v, scope, state);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      comprTermVars(term, scope, state);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') termVars(part, scope, state);
      break;
    default:
      break;
  }
}
