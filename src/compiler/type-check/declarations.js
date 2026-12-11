// The declarations refusals OPA makes before its functions, safety and types stages
// (L035-type-check): an assign inside a negated expression, a call inside a rule's
// argument pattern, and a variable referenced above its assignment.

import { CODES } from '../../core/errors.js';

function isAssignCall(term) {
  return term?.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'assign';
}

function scanNegatedAssigns(body, negated, errors) {
  for (const lit of body) {
    const neg = negated || lit.negated === true;
    if (neg && lit.kind === 'Expr' && isAssignCall(lit.term)) {
      errors.push({ code: CODES.compile, message: 'cannot assign vars inside negated expression' });
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      scanNegatedAssigns(lit.left, neg, errors);
      scanNegatedAssigns(lit.right, neg, errors);
    } else if (lit.kind === 'Every') scanNegatedAssigns(lit.body, neg, errors);
  }
}

function collectVars(term, out) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') {
    out.push(term.name);
    return;
  }
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) for (const item of value) collectVars(item, out);
    else if (value && typeof value === 'object') collectVars(value, out);
  }
}

function comprBoundVars(body, bound) {
  for (const lit of body) {
    if (lit.kind === 'Expr' && isAssignCall(lit.term)) collectVars(lit.term.args[0], bound);
    if (lit.kind === 'Some') for (const v of lit.vars) bound.push(v.name);
    if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
      collectVars(lit.key, bound);
      collectVars(lit.value, bound);
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      comprBoundVars(lit.left, bound);
      comprBoundVars(lit.right, bound);
    }
    if (lit.kind === 'Every') comprBoundVars(lit.body, bound);
  }
}

function comprRefs(term, out) {
  const inner = [];
  const terms = term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term];
  for (const t of terms) refsOf(t, inner);
  for (const lit of term.body) literalVars(lit, inner);
  const bound = [];
  comprBoundVars(term.body, bound);
  for (const v of inner) if (!bound.includes(v)) out.push(v);
}

function callRefs(term, out) {
  if (term.fn.kind === 'Ref') for (const seg of term.fn.path) refsOf(seg, out);
  else refsOf(term.fn, out);
  for (const a of term.args) refsOf(a, out);
}

function refsOf(term, out) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Var':
      out.push(term.name);
      break;
    case 'Ref':
      refsOf(term.head, out);
      for (const seg of term.path) refsOf(seg, out);
      break;
    case 'Call':
      callRefs(term, out);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) refsOf(item, out);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        refsOf(k, out);
        refsOf(v, out);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr':
      comprRefs(term, out);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') refsOf(part, out);
      break;
    default:
      break;
  }
}

function patternVarsOfTerm(term, out) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') out.push(term.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) patternVarsOfTerm(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      patternVarsOfTerm(k, out);
      patternVarsOfTerm(v, out);
    }
  }
}

function literalVars(lit, out) {
  if (lit.kind === 'Expr' && isAssignCall(lit.term) && lit.term.args.length === 2) {
    refsOf(lit.term.args[1], out);
  } else refsOf(lit.term, out);
  refsOf(lit.domain, out);
  if (lit.kind === 'SomeIn' || lit.kind === 'Every') {
    const pattern = [];
    patternVarsOfTerm(lit.key, pattern);
    patternVarsOfTerm(lit.value, pattern);
    const refs = [];
    refsOf(lit.key, refs);
    refsOf(lit.value, refs);
    for (const v of refs) if (!pattern.includes(v)) out.push(v);
    if (lit.kind === 'Every') {
      const bodyRefs = [];
      for (const inner of lit.body) literalVars(inner, bodyRefs);
      for (const v of bodyRefs) if (!pattern.includes(v)) out.push(v);
    }
  } else {
    refsOf(lit.key, out);
    refsOf(lit.value, out);
    for (const side of [lit.left, lit.right, lit.body]) {
      if (Array.isArray(side)) for (const inner of side) literalVars(inner, out);
    }
  }
  for (const m of lit.with ?? []) refsOf(m.value, out);
}

export function referencedAboveErrors(program) {
  const errors = [];
  const scanBody = (body) => {
    const assigns = [];
    body.forEach((lit, index) => {
      if (lit.kind === 'Expr' && isAssignCall(lit.term)) {
        const vars = [];
        collectVars(lit.term.args[0], vars);
        for (const name of vars) assigns.push({ name, index });
      }
    });
    for (const { name, index } of assigns) {
      const before = [];
      for (let i = 0; i < index; i++) literalVars(body[i], before);
      if (before.includes(name)) errors.push({ code: CODES.compile, message: `var ${name} referenced above` });
    }
    for (const lit of body) {
      if (lit.kind === 'Every') scanBody(lit.body);
      if (lit.kind === 'And' || lit.kind === 'Or') {
        scanBody(lit.left);
        scanBody(lit.right);
      }
    }
  };
  const scanRule = (rule) => {
    scanBody(rule.body);
    if (rule.else) scanRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) scanRule(rule);
  scanBody(program.query);
  return errors;
}

export function argCallErrors(program) {
  const errors = [];
  const hasCall = (term) => {
    if (!term || typeof term !== 'object') return false;
    if (term.kind === 'Call') return true;
    return Object.values(term).some((v) => (Array.isArray(v) ? v.some(hasCall) : hasCall(v)));
  };
  const scanRule = (rule) => {
    if ((rule.args ?? []).some(hasCall)) {
      errors.push({ code: CODES.compile, message: 'rule arguments cannot contain calls' });
    }
    if (rule.else) scanRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) scanRule(rule);
  return errors;
}

export function negatedAssignErrors(program, part) {
  const errors = [];
  if (part === 'query') {
    scanNegatedAssigns(program.query, false, errors);
    return errors;
  }
  const scanRule = (rule) => {
    scanNegatedAssigns(rule.body, false, errors);
    if (rule.else) scanRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) scanRule(rule);
  return errors;
}

