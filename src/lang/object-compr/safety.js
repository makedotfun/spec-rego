// Safety checks inside ObjectCompr nodes (after locals stage so inner scopes are already resolved).

import { patternVars } from '../../compiler/modules/safety.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { afterStages } from '../../core/compile.js';
import { CODES, regoError } from '../../core/errors.js';

const ROOTS = new Set(['data', 'input']);
const ignoredVar = (name) => name === '_' || name.startsWith('$') || /^_\$\d+$/.test(name);

function checkTerm(term, produced, required) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Var':
      if (!ROOTS.has(term.name) && !produced.has(term.name)) required.push(term.name);
      break;
    case 'Ref':
      checkRef(term, produced, required);
      break;
    case 'Call':
      checkCall(term, produced, required);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) checkTerm(item, produced, required);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        checkTerm(k, produced, required);
        checkTerm(v, produced, required);
      }
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') checkTerm(part, produced, required);
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      checkBody(term.body, produced);
      break;
    case 'ObjectCompr':
      checkObjectCompr(term, produced);
      break;
    default:
      break;
  }
}

function checkRef(term, produced, required) {
  let safe;
  if (term.head.kind === 'Var') {
    safe = ROOTS.has(term.head.name) || produced.has(term.head.name);
    if (!safe) required.push(term.head.name);
  } else {
    checkTerm(term.head, produced, required);
    safe = true;
  }
  for (const seg of term.path) {
    if (seg.kind === 'Var') {
      if (safe) produced.add(seg.name);
      else required.push(seg.name);
    } else {
      checkTerm(seg, produced, required);
    }
  }
}

function checkEq(a, b, produced, required) {
  const prodA = new Set(produced);
  const reqA = [];
  checkTerm(a, prodA, reqA);
  const prodB = new Set(produced);
  const reqB = [];
  checkTerm(b, prodB, reqB);
  for (const v of prodA) produced.add(v);
  for (const v of prodB) produced.add(v);
  const patA = [];
  const patB = [];
  patternVars(a, patA);
  patternVars(b, patB);
  if (reqB.every((v) => produced.has(v) || patA.includes(v))) for (const v of patA) produced.add(v);
  if (reqA.every((v) => produced.has(v) || patB.includes(v))) for (const v of patB) produced.add(v);
  for (const v of reqA) required.push(v);
  for (const v of reqB) required.push(v);
}

function checkCall(term, produced, required) {
  const name = term.target?.kind === 'builtin' ? term.target.name : null;
  if (name === 'assign') {
    checkTerm(term.args[1], produced, required);
    const vars = [];
    patternVars(term.args[0], vars);
    for (const v of vars) produced.add(v);
    return;
  }
  if (name === 'eq') {
    checkEq(term.args[0], term.args[1], produced, required);
    return;
  }
  for (const arg of term.args) checkTerm(arg, produced, required);
  const arity = term.target?.kind === 'builtin' ? catalogueEntry(name)?.arity : null;
  if (arity !== null && arity !== undefined && term.args.length === arity + 1) {
    const outVars = [];
    patternVars(term.args[arity], outVars);
    for (const v of outVars) produced.add(v);
  }
}

function checkNegated(lit, produced) {
  const nProd = new Set(produced);
  const nReq = [];
  if (lit.kind === 'Expr') checkTerm(lit.term, nProd, nReq);
  for (const v of nReq) {
    if (!produced.has(v) && !ignoredVar(v)) {
      throw regoError(CODES.unsafeVar, `var ${v} is unsafe`);
    }
  }
}

function checkLiteral(lit, produced, required) {
  for (const m of lit.with ?? []) checkTerm(m.value, produced, required);
  if (lit.negated) {
    checkNegated(lit, produced);
    return;
  }
  if (lit.kind === 'Expr') checkTerm(lit.term, produced, required);
  else if (lit.kind === 'SomeIn') {
    checkTerm(lit.domain, produced, required);
    const vars = [];
    if (lit.key) patternVars(lit.key, vars);
    patternVars(lit.value, vars);
    for (const v of vars) produced.add(v);
  } else if (lit.kind === 'Every') {
    checkTerm(lit.domain, produced, required);
    const eProd = new Set(produced);
    if (lit.key?.kind === 'Var') eProd.add(lit.key.name);
    if (lit.value?.kind === 'Var') eProd.add(lit.value.name);
    checkBody(lit.body, eProd);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    for (const side of [lit.left, lit.right]) {
      const sub = checkBody(side, produced);
      for (const v of sub.required) required.push(v);
      for (const v of sub.produced) produced.add(v);
    }
  }
}

function checkBody(body, outerProduced) {
  const produced = new Set(outerProduced);
  const required = [];
  for (const lit of body) checkLiteral(lit, produced, required);
  return { produced, required };
}

function checkObjectCompr(node, outerProduced) {
  const { produced, required } = checkBody(node.body, outerProduced);
  checkTerm(node.key, produced, required);
  checkTerm(node.value, produced, required);
  for (const name of required) {
    if (!produced.has(name) && !ignoredVar(name)) {
      throw regoError(CODES.unsafeVar, `var ${name} is unsafe`);
    }
  }
}

function checkRule(rule) {
  const init = new Set();
  for (const a of rule.args ?? []) {
    const vars = [];
    patternVars(a, vars);
    for (const v of vars) init.add(v);
  }
  const { produced } = checkBody(rule.body, init);
  for (const seg of rule.ref.path) checkTerm(seg, produced, []);
  if (rule.key) checkTerm(rule.key, produced, []);
  if (rule.value) checkTerm(rule.value, produced, []);
  if (rule.else) checkRule(rule.else);
}

afterStages((program) => {
  for (const mod of program.modules) for (const rule of mod.rules) checkRule(rule);
  checkBody(program.query, new Set());
});
