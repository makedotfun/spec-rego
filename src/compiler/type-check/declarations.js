// The declarations refusals OPA makes before its functions, safety and types stages
// (L035-type-check): an assign inside a negated expression, a call inside a rule's
// argument pattern, a variable referenced above its assignment, and an assign target
// that is not a variable or a pattern of them (`cannot assign to call`), which OPA's
// locals stage refuses before any undefined function inside the target is judged.

import { CODES } from '../../core/errors.js';
import { compare, typeName } from '../../core/value.js';
import { assignSeqProgram } from './seq.js';
import { isAssignCall, literalVars, targetVars } from './decl-refs.js';

function scanNegatedAssigns(body, negated, errors) {
  for (const lit of body) {
    const neg = negated || lit.negated === true;
    if (neg && lit.kind === 'Expr' && isAssignCall(lit.term)) {
      errors.push({ code: CODES.compile, message: 'cannot assign vars inside negated expression', seq: lit._seq ?? 0 });
    }
    if (lit.kind === 'And' || lit.kind === 'Or') {
      scanNegatedAssigns(lit.left, neg, errors);
      scanNegatedAssigns(lit.right, neg, errors);
    } else if (lit.kind === 'Every') scanNegatedAssigns(lit.body, neg, errors);
  }
}

// The locals stage's refusals in one source-order walk: an assign target that is not
// a variable or an array/object pattern of them (the offending term in the order OPA
// walks a target, an object's values in key order), a whole target naming a root
// document in a module's rule, and a variable referenced above its assignment. OPA
// reports them together in source order, so one counter orders them all. A negated
// assign is the negated refusal's, so its target is skipped.
const TARGET_KIND_NAMES = {
  Ref: 'ref', Call: 'call', SetTerm: 'set', ArrayCompr: 'arraycomprehension',
  ObjectCompr: 'objectcomprehension', SetCompr: 'setcomprehension', Template: 'templatestring',
};

function targetKindName(term) {
  return term.kind === 'Scalar' ? typeName(term.value) : (TARGET_KIND_NAMES[term.kind] ?? term.kind.toLowerCase());
}

function isRootTerm(term) {
  return term.kind === 'Ref' && term.path.length === 0 && term.head.kind === 'Var' &&
    (term.head.name === 'input' || term.head.name === 'data');
}

function collectDeclarations(program, part) {
  assignSeqProgram(program);
  const errors = [];
  let seq = 0;
  const fail = (kind, message, mod, at) => {
    errors.push({ code: CODES.compile, message, kind, mod, seq: at, sub: errors.length });
  };
  const walkTarget = (term, whole, inModule, mod, at) => {
    if (!term || typeof term !== 'object') return;
    if (term.kind === 'Var') return;
    if (term.kind === 'ArrayTerm') {
      for (const item of term.items) walkTarget(item, false, inModule, mod, at);
      return;
    }
    if (term.kind === 'ObjectTerm') {
      const scalarKeys = term.entries.every(([k]) => k.kind === 'Scalar');
      const entries = scalarKeys
        ? [...term.entries].sort((a, b) => compare(a[0].value, b[0].value))
        : term.entries;
      for (const [, v] of entries) walkTarget(v, false, inModule, mod, at);
      return;
    }
    if (isRootTerm(term)) {
      if (whole && inModule) {
        fail('target', `variables must not shadow ${term.head.name} (use a different variable name)`, mod, at);
      }
      return;
    }
    fail('target', `cannot assign to ${targetKindName(term)}`, mod, at);
  };
  const walkTerm = (term, inModule, mod) => {
    if (!term || typeof term !== 'object') return;
    if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
      scanBody(term.body, inModule, mod);
      for (const t of term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term]) walkTerm(t, inModule, mod);
      return;
    }
    for (const value of Object.values(term)) {
      if (Array.isArray(value)) for (const item of value) walkTerm(item, inModule, mod);
      else if (value && typeof value === 'object') walkTerm(value, inModule, mod);
    }
  };
  const scanBody = (body, inModule, mod) => {
    const assigns = [];
    body.forEach((lit, index) => {
      const at = lit._seq ?? seq++;
      lit._declSeq = at;
      if (lit.kind === 'Expr' && isAssignCall(lit.term)) {
        const vars = [];
        targetVars(lit.term.args[0], vars);
        for (const name of vars) assigns.push({ name, index, at });
      }
    });
    for (const { name, index, at } of assigns) {
      const before = [];
      for (let i = 0; i < index; i++) literalVars(body[i], before);
      if (before.includes(name)) fail('above', `var ${name} referenced above`, mod, at);
    }
    for (const lit of body) {
      const at = lit._declSeq;
      if (lit.kind === 'Expr' && isAssignCall(lit.term) && lit.term.args.length === 2) {
        if (lit.negated !== true) walkTarget(lit.term.args[0], true, inModule, mod, at);
        walkTerm(lit.term.args[1], inModule, mod);
      } else {
        walkTerm(lit.term, inModule, mod);
        walkTerm(lit.domain, inModule, mod);
        walkTerm(lit.key, inModule, mod);
        walkTerm(lit.value, inModule, mod);
      }
      for (const m of lit.with ?? []) walkTerm(m.value, inModule, mod);
      if (lit.kind === 'Every') scanBody(lit.body, inModule, mod);
      if (lit.kind === 'And' || lit.kind === 'Or') {
        scanBody(lit.left, inModule, mod);
        scanBody(lit.right, inModule, mod);
      }
      if (Array.isArray(lit.body) && lit.kind !== 'Every') scanBody(lit.body, inModule, mod);
    }
  };
  if (part !== 'query') {
    program.modules.forEach((mod, modIdx) => {
      const scanRule = (rule) => {
        scanBody(rule.body, true, modIdx);
        for (const seg of rule.ref.path) walkTerm(seg, true, modIdx);
        walkTerm(rule.key, true, modIdx);
        walkTerm(rule.value, true, modIdx);
        for (const a of rule.args ?? []) walkTerm(a, true, modIdx);
        if (rule.else) scanRule(rule.else);
      };
      for (const rule of mod.rules) scanRule(rule);
    });
  }
  if (part !== 'rules') scanBody(program.query, false, program.modules.length);
  return errors.sort((a, b) => a.mod - b.mod || a.seq - b.seq || a.sub - b.sub);
}

export function referencedAboveErrors(program) {
  return collectDeclarations(program, 'all')
    .filter((e) => e.kind === 'above')
    .map(({ code, message }) => ({ code, message }));
}

export function assignTargetErrors(program, part = 'all') {
  return collectDeclarations(program, part)
    .filter((e) => e.kind === 'target')
    .map(({ code, message }) => ({ code, message }));
}

/**
 * The declarations refusals of one part in OPA's order: the locals stage's errors
 * (cannot assign, root-document shadowing, referenced above) in source order, as
 * OPA's stage reports them together.
 */
export function declarationErrors(program, part = 'all') {
  return collectDeclarations(program, part).map(({ code, message }) => ({ code, message }));
}

/** The declarations refusals with source positions, for merging with the unused
 * declarations OPA reports in the same position order. */
export function declarationErrorsSeq(program, part = 'all') {
  return collectDeclarations(program, part).map(({ code, message, seq }) => ({ code, message, seq }));
}

export function argCallErrorsSeq(program) {
  assignSeqProgram(program);
  const errors = [];
  const hasCall = (term) => {
    if (!term || typeof term !== 'object') return false;
    if (term.kind === 'Call') return true;
    return Object.values(term).some((v) => (Array.isArray(v) ? v.some(hasCall) : hasCall(v)));
  };
  const scanRule = (rule) => {
    if ((rule.args ?? []).some(hasCall)) {
      errors.push({ code: CODES.compile, message: 'rule arguments cannot contain calls', seq: rule.args[0]?._seq ?? 0 });
    }
    if (rule.else) scanRule(rule.else);
  };
  for (const mod of program.modules) for (const rule of mod.rules) scanRule(rule);
  return errors;
}

export function argCallErrors(program) {
  return argCallErrorsSeq(program).map(({ code, message }) => ({ code, message }));
}

export function negatedAssignErrorsSeq(program, part) {
  assignSeqProgram(program);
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

export function negatedAssignErrors(program, part) {
  return negatedAssignErrorsSeq(program, part).map(({ code, message }) => ({ code, message }));
}

