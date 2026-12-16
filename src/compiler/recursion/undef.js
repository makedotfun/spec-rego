// Whether the core modules stage's "undefined function data.…" refusal actually names an existing rule whose calls
// pass OPA's CheckUndefinedFuncs (so the refusal belongs to the later type stage, after recursion).

import { walk } from '../../core/ast-walk.js';
import { nodeAt } from '../../core/rule-tree.js';

function dotted(fn) {
  if (fn?.kind !== 'Ref' || fn.head?.kind !== 'Var') return null;
  const parts = [fn.head.name];
  for (const seg of fn.path ?? []) {
    if (seg.kind !== 'Scalar' || typeof seg.value !== 'string') return null;
    parts.push(seg.value);
  }
  return parts.join('.');
}

function walkCallTerm(term, top, name, arity, state) {
  if (dotted(term.fn) === name) {
    const given = term.args.length;
    const fits = top ? (given === arity || given === arity + 1) : given === arity;
    if (!fits) state.bad = true;
  }
  walkTerm(term.fn, false, name, arity, state);
  for (const arg of term.args) walkTerm(arg, false, name, arity, state);
}

function walkRefTerm(term, name, arity, state) {
  walkTerm(term.head, false, name, arity, state);
  for (const seg of term.path) walkTerm(seg, false, name, arity, state);
}

function walkItemsTerm(items, name, arity, state) {
  for (const item of items) walkTerm(item, false, name, arity, state);
}

function walkObjectTerm(term, name, arity, state) {
  for (const [k, v] of term.entries) {
    walkTerm(k, false, name, arity, state);
    walkTerm(v, false, name, arity, state);
  }
}

function walkClosureTerm(term, name, arity, state) {
  for (const field of ['term', 'key', 'value']) walkTerm(term[field], false, name, arity, state);
  walkBody(term.body, name, arity, state);
}

function walkTemplateTerm(term, name, arity, state) {
  for (const part of term.parts) if (typeof part !== 'string') walkTerm(part, false, name, arity, state);
}

function walkEveryTerm(term, name, arity, state) {
  walkTerm(term.key, false, name, arity, state);
  walkTerm(term.value, false, name, arity, state);
  walkTerm(term.domain, false, name, arity, state);
  walkBody(term.body, name, arity, state);
}

function walkTerm(term, top, name, arity, state) {
  if (term === null || term === undefined || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Scalar':
    case 'Var': return;
    case 'Call': walkCallTerm(term, top, name, arity, state); return;
    case 'Ref': walkRefTerm(term, name, arity, state); return;
    case 'ArrayTerm':
    case 'SetTerm': walkItemsTerm(term.items, name, arity, state); return;
    case 'ObjectTerm': walkObjectTerm(term, name, arity, state); return;
    case 'ArrayCompr':
    case 'SetCompr':
    case 'ObjectCompr': walkClosureTerm(term, name, arity, state); return;
    case 'Template': walkTemplateTerm(term, name, arity, state); return;
    case 'Every': walkEveryTerm(term, name, arity, state); return;
    default: break;
  }
}

function walkLiteral(lit, name, arity, state) {
  if (lit.negated) return;
  if (lit.kind === 'Expr') walkTerm(lit.term, lit.term?.kind === 'Call', name, arity, state);
  else if (lit.kind === 'SomeIn') {
    walkTerm(lit.key, false, name, arity, state);
    walkTerm(lit.value, false, name, arity, state);
    walkTerm(lit.domain, false, name, arity, state);
  } else if (lit.kind === 'Every') {
    walkTerm(lit.domain, false, name, arity, state);
    walkBody(lit.body, name, arity, state);
  } else if (lit.kind === 'And' || lit.kind === 'Or') {
    walkBody(lit.left, name, arity, state);
    walkBody(lit.right, name, arity, state);
  }
  for (const mod of lit.with ?? []) {
    walkTerm(mod.target, false, name, arity, state);
    walkTerm(mod.value, false, name, arity, state);
  }
}

function walkBody(body, name, arity, state) {
  for (const lit of body ?? []) walkLiteral(lit, name, arity, state);
}

function walkRule(rule, name, arity, state) {
  for (const seg of rule.ref?.path ?? []) walkTerm(seg, false, name, arity, state);
  for (const arg of rule.args ?? []) walkTerm(arg, false, name, arity, state);
  walkTerm(rule.key, false, name, arity, state);
  walkTerm(rule.value, false, name, arity, state);
  walkBody(rule.body, name, arity, state);
  if (rule.else !== null && rule.else !== undefined) walkRule(rule.else, name, arity, state);
}

function callFits(program, name) {
  if (!name.startsWith('data.')) return false;
  const node = nodeAt(program.tree, name.slice('data.'.length).split('.'));
  const rules = node?.rules;
  if (rules === null || rules === undefined) return false;
  const arity = rules.rules?.[0]?.args?.length ?? rules.default?.args?.length ?? 0;
  const state = { bad: false };
  for (const module of program.modules) {
    for (const rule of module.rules) walkRule(rule, name, arity, state);
  }
  return !state.bad;
}

/** Whether every error of the core's "undefined function" refusal is actually a later type-stage error. */
export function undefinedIsLate(program, error) {
  if (error?.code !== 'rego_type_error') return false;
  const errors = error.errors ?? [error];
  if (errors.length === 0) return false;
  for (const e of errors) {
    const match = /^undefined function (.+)$/.exec(e.message);
    if (match === null || !callFits(program, match[1])) return false;
  }
  return true;
}

function callName(node) {
  if (node.kind !== 'Call') return null;
  if (node.target?.kind === 'builtin') return node.target.name;
  return dotted(node.fn);
}

function moduleCallNames(modules) {
  const names = new Set();
  walk(modules, (node) => {
    const name = callName(node);
    if (name !== null) names.add(name);
    return true;
  });
  return names;
}

/** Whether every error of a modules-stage type refusal can only come from the query, not module rules. */
export function errorOnlyFromQuery(program, error) {
  if (error?.code !== 'rego_type_error') return false;
  const errors = error.errors ?? [error];
  if (errors.length === 0) return false;
  const names = moduleCallNames(program.modules);
  for (const e of errors) {
    const match = /^(?:undefined function (.+)|(.+): arity mismatch|function (.+) has arity .+)$/.exec(e.message);
    if (match === null) return false;
    const name = match[1] ?? match[2] ?? match[3];
    if (names.has(name)) return false;
  }
  return true;
}
