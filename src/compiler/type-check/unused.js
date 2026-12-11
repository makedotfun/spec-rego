// The locals stage's unused declarations (L035-type-check): a `some` or `every`
// variable nothing in its scope uses.

import { CODES } from '../../core/errors.js';
import { assignSeqProgram } from './seq.js';
import { collectVars, isAssignCall, patternVarsOfTerm } from './decl-refs.js';

// The locals stage's unused declarations: a `some` or `every` variable nothing in its
// scope uses. The modules stage's own refusals can precede the locals stage, so the
// review asks for these before the safety verdict, as OPA's stage order does.
function useName(stack, name) {
  for (let i = stack.length - 1; i >= 0; i--) {
    const entry = stack[i].declared.get(name);
    if (entry !== undefined) {
      entry.used = true;
      return;
    }
    if (stack[i].shadow.has(name)) return;
  }
}

function useTerm(term, stack, state) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Var') {
    useName(stack, term.name);
    return;
  }
  if (term.kind === 'ArrayCompr' || term.kind === 'SetCompr' || term.kind === 'ObjectCompr') {
    const inner = unusedInBody(term.body, stack, state);
    for (const t of term.kind === 'ObjectCompr' ? [term.key, term.value] : [term.term]) useTerm(t, stack, state);
    closeScope(inner, state);
    stack.pop();
    return;
  }
  for (const value of Object.values(term)) {
    if (Array.isArray(value)) for (const item of value) useTerm(item, stack, state);
    else if (value && typeof value === 'object') useTerm(value, stack, state);
  }
}

function declarePattern(scope, term) {
  const vars = [];
  patternVarsOfTerm(term, vars);
  for (const name of vars) scope.shadow.add(name);
}

function unusedEvery(lit, stack, state) {
  useTerm(lit.domain, stack, state);
  const inner = { declared: new Map(), shadow: new Set() };
  for (const v of [lit.key, lit.value]) {
    if (v?.kind === 'Var' && v.name !== '_') inner.declared.set(v.name, { site: lit, used: false });
  }
  stack.push(inner);
  unusedInBody(lit.body, stack, state, true);
  closeScope(inner, state);
  stack.pop();
}

function unusedLit(lit, stack, state, scope) {
  if (lit.kind === 'Some') {
    for (const v of lit.vars) {
      if (v.name !== '_') scope.declared.set(v.name, { site: lit, used: false });
    }
  } else if (lit.kind === 'SomeIn') {
    useTerm(lit.domain, stack, state);
    declarePattern(scope, lit.key);
    declarePattern(scope, lit.value);
  } else if (lit.kind === 'Every') {
    unusedEvery(lit, stack, state);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    for (const side of [lit.left, lit.right]) {
      const sideScope = unusedInBody(side, stack, state);
      closeScope(sideScope, state);
      stack.pop();
    }
  } else if (lit.kind === 'Expr' && isAssignCall(lit.term) && lit.term.args.length === 2) {
    useTerm(lit.term.args[1], stack, state);
    declarePattern(scope, lit.term.args[0]);
  } else {
    useTerm(lit.term, stack, state);
    if (Array.isArray(lit.body)) unusedInBody(lit.body, stack, state);
  }
  for (const m of lit.with ?? []) useTerm(m.value, stack, state);
}

function unusedInBody(body, stack, state, reuseTop = false) {
  const scope = reuseTop ? stack[stack.length - 1] : { declared: new Map(), shadow: new Set() };
  if (!reuseTop) stack.push(scope);
  for (const lit of body) {
    if (state.done) break;
    unusedLit(lit, stack, state, scope);
  }
  return scope;
}

function closeScope(scope, state) {
  if (state.done) return;
  const unused = [...scope.declared.entries()].filter(([, e]) => !e.used);
  if (unused.length > 0) {
    state.done = true;
    for (const [name, e] of unused) {
      state.errors.push({ code: CODES.compile, message: `declared var ${name} unused`, line: e.site?.line ?? 0, col: e.site?.col ?? 0, mod: state.mod, seq: e.site?._seq ?? 0 });
    }
  }
}

export function unusedVarErrorsPositioned(program, part) {
  assignSeqProgram(program);
  const state = { done: false, errors: [], mod: 0 };
  if (part === 'query') {
    const scope = unusedInBody(program.query, [], state);
    closeScope(scope, state);
  } else {
    program.modules.forEach((mod, modIdx) => {
      state.mod = modIdx;
      const scanRule = (rule) => {
        if (state.done) return;
        const stack = [{ declared: new Map(), shadow: new Set() }];
        const argVars = [];
        for (const a of rule.args ?? []) patternVarsOfTerm(a, argVars);
        for (const name of argVars) stack[0].shadow.add(name);
        const scope = unusedInBody(rule.body, stack, state);
        for (const seg of rule.ref.path) {
          const vars = [];
          collectVars(seg, vars);
          for (const name of vars) if (scope.declared.has(name)) scope.declared.get(name).used = true;
        }
        for (const t of [rule.key, rule.value]) {
          const vars = [];
          collectVars(t, vars);
          for (const name of vars) if (scope.declared.has(name)) scope.declared.get(name).used = true;
        }
        closeScope(scope, state);
        if (rule.else) scanRule(rule.else);
      };
      for (const rule of mod.rules) scanRule(rule);
    });
  }
  return state.errors
    .sort((a, b) => a.mod - b.mod || a.line - b.line || a.col - b.col)
    .map(({ code, message, seq }) => ({ code, message, seq }));
}

export function unusedVarErrors(program, part) {
  return unusedVarErrorsPositioned(program, part).map(({ code, message }) => ({ code, message }));
}
