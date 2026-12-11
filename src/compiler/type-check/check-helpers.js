// The types stage (L035-type-check): every rule body and the query type-checked, with rule
// and function result types inferred from the rules themselves. Errors are collected across
// all rules and reported in OPA's order: module errors by source position (a node's start:
// a call's function, an infix call's left operand, a ref's head), the query's in the order
// they are found. Rules are checked before the query, as OPA compiles the modules first.


import { ANY, deref, unionOf } from './types.js';
import { elemType, keyType } from './decl.js';
import { refText, termText } from './text.js';
import { hoistBody, hoistRule } from './hoist.js';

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
    if (!domainFailed) cx.record(lit.domain, `undefined ref: ${domainText(lit.domain, cx)}${suffix}`);
    return { elem: ANY, keyT: ANY };
  }
  return { elem: unionOf(iterable.map(elemType)), keyT: unionOf(iterable.map(keyType)) };
}

function domainText(term, cx) {
  return term.kind === 'Ref' ? refText(term, cx) : termText(term, cx);
}

// OPA's local-variable numbering: the declared locals (assign targets, `some` and
// `some … in` and `every` variables, rule arguments) numbered in order of first
// declaration within their scope (a rule, an else, a comprehension, an every body),
// the modules' scopes in file order with one counter, the query's apart; eq-bound
// variables are not locals and take no number. After them, the calls OPA hoists out
// of composite ref heads and the locals its some-in/every and ref rewrites allocate
// continue the same counter. The index is recorded per variable or call node, as one
// name in two scopes is two locals.
export function localIndices(program, ordered) {
  const moduleState = { counter: 0, index: new Map(), callIndex: new Map() };
  for (const mod of ordered) for (const rule of mod.rules) ruleVars(rule, moduleState);
  const queryState = { counter: 0, index: new Map(), callIndex: new Map() };
  bodyVars(program.query, new Map(), queryState);
  for (const mod of ordered) for (const rule of mod.rules) hoistRule(rule, moduleState);
  hoistBody(program.query, queryState);
  return {
    localIndex: moduleState.index, queryLocalIndex: queryState.index,
    callIndex: moduleState.callIndex, queryCallIndex: queryState.callIndex,
  };
}

function ruleVars(rule, state) {
  const scope = new Map();
  for (const a of rule.args ?? []) declarePattern(a, scope, state, true);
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
      if (lit.key) declarePattern(lit.key, scope, state, true);
      declarePattern(lit.value, scope, state, true);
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

// The variables a pattern declares: an assign target's values (never its keys), a
// some-in/every/argument pattern's variables throughout.
function declarePattern(term, scope, state, keysToo) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') varIndex(term, scope, state);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) declarePattern(item, scope, state, keysToo);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      if (keysToo) declarePattern(k, scope, state, keysToo);
      declarePattern(v, scope, state, keysToo);
    }
  } else termVars(term, scope, state);
}

function comprTermVars(term, scope, state) {
  const inner = new Map(scope);
  bodyVars(term.body, inner, state);
  if (term.kind === 'ObjectCompr') {
    termVars(term.key, inner, state);
    termVars(term.value, inner, state);
  } else termVars(term.term, inner, state);
}

function callTermVars(term, scope, state) {
  if (term.target?.kind === 'builtin' && term.target.name === 'assign' && term.args.length === 2) {
    declarePattern(term.args[0], scope, state, false);
    termVars(term.args[1], scope, state);
    return;
  }
  if (term.fn.kind === 'Ref') for (const s of term.fn.path) termVars(s, scope, state);
  else termVars(term.fn, scope, state);
  for (const a of term.args) termVars(a, scope, state);
}

function termVars(term, scope, state) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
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

