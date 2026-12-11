// The functions stage (L035-type-check): every call of an undefined function and every call
// of the wrong arity, reported as OPA's checkUndefinedFuncs reports them. Module errors are
// collected in source order (a call's position is its function's), the query's in the order
// found (arguments before their call, as OPA's query check walks). Rules are checked before
// the query, as OPA compiles the modules first.

import { catalogueEntry } from '../../core/catalogue.js';
import { CODES } from '../../core/errors.js';
import { refPathText } from '../../core/text.js';
import { compareStrings, isNumber, keyOf } from '../../core/value.js';
import { termText } from './text.js';

function segKey(v) {
  return isNumber(v) ? `n:${v.text}` : keyOf(v);
}

function nodeAt(tree, path) {
  return path.reduce((node, seg) => node?.children.get(segKey(seg)), tree);
}

function sortedModules(program) {
  return program.modules
    .map((mod, idx) => ({ mod, name: `module-${idx}.rego` }))
    .sort((a, b) => compareStrings(a.name, b.name))
    .map((entry) => entry.mod);
}

const SPECIALS = new Map([
  ['eq', { arity: 2, tooMany: 'eq: too many arguments' }],
  ['assign', { arity: 2, tooMany: null }],
  ['internal.member_2', { arity: 2, tooMany: null }],
  ['internal.member_3', { arity: 3, tooMany: null }],
]);

function checkBuiltinArity(call, name, record) {
  const special = SPECIALS.get(name);
  if (special !== undefined) {
    const max = special.tooMany !== null ? special.arity : special.arity + 1;
    if (call.args.length < special.arity) record(call, `${name}: arity mismatch`);
    else if (call.args.length > max) {
      record(call, special.tooMany ?? `${name}: arity mismatch`);
    }
    return;
  }
  const entry = catalogueEntry(name);
  if (entry === undefined) return;
  if (call.args.length < entry.arity || call.args.length > entry.arity + 1) {
    record(call, `${name}: arity mismatch`);
  }
}

function checkFunctionArity(call, target, tree, inQuery, record) {
  const rs = nodeAt(tree, target.path)?.rules;
  if (!rs) return;
  const arity = rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
  if (call.args.length < arity || call.args.length > arity + 1) {
    const path = refPathText(target.path);
    record(call, inQuery ? `${path}: arity mismatch` : `function ${path} has arity ${arity}, got ${call.args.length} arguments`);
  }
}

function checkCall(call, tree, inQuery, record) {
  const target = call.target;
  if (target === null || target === undefined) {
    record(call, `undefined function ${termText(call.fn)}`);
    return;
  }
  if (target.kind === 'builtin') checkBuiltinArity(call, target.name, record);
  else checkFunctionArity(call, target, tree, inQuery, record);
}

function walkTerm(term, tree, inQuery, record, postOrder) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Call': {
      if (!postOrder) checkCall(term, tree, inQuery, record);
      walkTerm(term.fn, tree, inQuery, record, postOrder);
      for (const a of term.args) walkTerm(a, tree, inQuery, record, postOrder);
      if (postOrder) checkCall(term, tree, inQuery, record);
      break;
    }
    case 'Ref':
      walkTerm(term.head, tree, inQuery, record, postOrder);
      for (const s of term.path) walkTerm(s, tree, inQuery, record, postOrder);
      break;
    case 'ArrayTerm':
    case 'SetTerm':
      for (const item of term.items) walkTerm(item, tree, inQuery, record, postOrder);
      break;
    case 'ObjectTerm':
      for (const [k, v] of term.entries) {
        walkTerm(k, tree, inQuery, record, postOrder);
        walkTerm(v, tree, inQuery, record, postOrder);
      }
      break;
    case 'ArrayCompr':
    case 'SetCompr':
      walkTerm(term.term, tree, inQuery, record, postOrder);
      walkBody(term.body, tree, inQuery, record, postOrder);
      break;
    case 'ObjectCompr':
      walkTerm(term.key, tree, inQuery, record, postOrder);
      walkTerm(term.value, tree, inQuery, record, postOrder);
      walkBody(term.body, tree, inQuery, record, postOrder);
      break;
    case 'Template':
      for (const part of term.parts) if (typeof part !== 'string') walkTerm(part, tree, inQuery, record, postOrder);
      break;
    default:
      break;
  }
}

function walkBody(body, tree, inQuery, record, postOrder) {
  for (const lit of body) {
    if (lit.kind === 'Expr') walkTerm(lit.term, tree, inQuery, record, postOrder);
    else if (lit.kind === 'SomeIn') {
      walkTerm(lit.domain, tree, inQuery, record, postOrder);
    } else if (lit.kind === 'Every') {
      walkTerm(lit.domain, tree, inQuery, record, postOrder);
      walkBody(lit.body, tree, inQuery, record, postOrder);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      walkBody(lit.left, tree, inQuery, record, postOrder);
      walkBody(lit.right, tree, inQuery, record, postOrder);
    }
    for (const m of lit.with ?? []) walkTerm(m.value, tree, inQuery, record, postOrder);
  }
}

function walkPattern(term, tree, record, postOrder) {
  if (!term || typeof term !== 'object') return;
  if (term.kind === 'Call') return;
  if (term.kind === 'Ref') {
    for (const s of term.path) walkPattern(s, tree, record, postOrder);
    return;
  }
  if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) walkPattern(item, tree, record, postOrder);
  } else if (term.kind === 'ObjectTerm') {
    for (const [k, v] of term.entries) {
      walkPattern(k, tree, record, postOrder);
      walkPattern(v, tree, record, postOrder);
    }
  }
}

function walkRule(rule, tree, record, postOrder) {
  for (const s of rule.ref.path) walkTerm(s, tree, false, record, postOrder);
  // A call inside an argument pattern is the declarations stage's refusal ("rule arguments
  // cannot contain calls"), never an undefined function.
  for (const a of rule.args ?? []) walkPattern(a, tree, record, postOrder);
  if (rule.key) walkTerm(rule.key, tree, false, record, postOrder);
  if (rule.value) walkTerm(rule.value, tree, false, record, postOrder);
  walkBody(rule.body, tree, false, record, postOrder);
  if (rule.else) walkRule(rule.else, tree, record, postOrder);
}

/**
 * The undefined-function and arity errors of `program`: the rules' in source order, or,
 * when the rules are clean, the query's in the order found. `part` is 'rules', 'query' or
 * 'all' (the default): OPA compiles the modules before the query, so a caller answering a
 * module-stage refusal asks for the rules alone first.
 */
export function checkFunctionsProgram(program, part = 'all') {
  const tree = program.tree;
  const errors = [];
  const record = (call, message) => {
    errors.push({ code: CODES.type, message });
  };
  if (part !== 'query') {
    for (const mod of sortedModules(program)) {
      for (const rule of mod.rules) walkRule(rule, tree, record, false);
    }
    if (errors.length > 0 || part === 'rules') return errors;
  }
  const queryErrors = [];
  walkBody(program.query, tree, true, (call, message) => {
    queryErrors.push({ code: CODES.type, message });
  }, true);
  return queryErrors;
}
