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
import { assignSeqProgram } from './seq.js';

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

// The output-argument form (one argument past the arity) is a call only where the call
// is a body expression itself; nested in a term the extra argument is an arity error.
// `eq` past two arguments is the types stage's error, after safety; the other specials'
// arity is judged here.
const SPECIALS = new Map([
  ['eq', { arity: 2, max: Infinity }],
  ['assign', { arity: 2, max: 3 }],
  ['internal.member_2', { arity: 2, max: 3 }],
  ['internal.member_3', { arity: 3, max: 4 }],
]);

function arityRange(arity, stmt) {
  return stmt ? [arity, arity + 1] : [arity, arity];
}

function checkBuiltinArity(call, name, stmt, record) {
  const special = SPECIALS.get(name);
  if (special !== undefined) {
    const max = stmt ? special.max : Math.min(special.max, special.arity);
    if (call.args.length < special.arity || call.args.length > max) {
      record(call, `${name}: arity mismatch`);
    }
    return;
  }
  const entry = catalogueEntry(name);
  if (entry === undefined) return;
  const [lo, hi] = arityRange(entry.arity, stmt);
  if (call.args.length < lo || call.args.length > hi) {
    record(call, `${name}: arity mismatch`);
  }
}

function checkFunctionArity(call, target, tree, inQuery, stmt, record) {
  const rs = nodeAt(tree, target.path)?.rules;
  if (!rs) return;
  const arity = rs.rules[0]?.args?.length ?? rs.default?.args?.length ?? 0;
  const [lo, hi] = arityRange(arity, stmt);
  if (call.args.length < lo || call.args.length > hi) {
    const path = refPathText(target.path);
    record(call, inQuery ? `${path}: arity mismatch` : `function ${path} has arity ${arity}, got ${call.args.length} argument${call.args.length === 1 ? '' : 's'}`);
  }
}

function checkCall(call, tree, inQuery, stmt, record) {
  const target = call.target;
  if (target === null || target === undefined) {
    record(call, `undefined function ${termText(call.fn)}`);
    return;
  }
  if (target.kind === 'builtin') checkBuiltinArity(call, target.name, stmt, record);
  else checkFunctionArity(call, target, tree, inQuery, stmt, record);
}

function walkCallTerm(term, tree, inQuery, record, postOrder, stmt) {
  if (!postOrder) checkCall(term, tree, inQuery, stmt, record);
  walkTerm(term.fn, tree, inQuery, record, postOrder);
  for (const a of term.args) walkTerm(a, tree, inQuery, record, postOrder);
  if (postOrder) checkCall(term, tree, inQuery, stmt, record);
}

function walkComprTerm(term, tree, inQuery, record, postOrder) {
  if (term.kind === 'ObjectCompr') {
    walkTerm(term.key, tree, inQuery, record, postOrder);
    walkTerm(term.value, tree, inQuery, record, postOrder);
  } else walkTerm(term.term, tree, inQuery, record, postOrder);
  walkBody(term.body, tree, inQuery, record, postOrder);
}

function walkTerm(term, tree, inQuery, record, postOrder, stmt = false) {
  if (!term || typeof term !== 'object') return;
  switch (term.kind) {
    case 'Call':
      walkCallTerm(term, tree, inQuery, record, postOrder, stmt);
      break;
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
    case 'ObjectCompr':
      walkComprTerm(term, tree, inQuery, record, postOrder);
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
    if (lit.kind === 'Expr') walkTerm(lit.term, tree, inQuery, record, postOrder, true);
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
  return checkFunctionsProgramSeq(program, part).map(({ code, message }) => ({ code, message }));
}

/** The rules' undefined-function and arity errors with source positions. */
export function checkFunctionsProgramSeq(program, part = 'all') {
  assignSeqProgram(program);
  const tree = program.tree;
  const errors = [];
  const record = (call, message) => {
    errors.push({ code: CODES.type, message, seq: call._seq ?? 0 });
  };
  if (part !== 'query') {
    for (const mod of sortedModules(program)) {
      for (const rule of mod.rules) walkRule(rule, tree, record, false);
    }
    if (errors.length > 0 || part === 'rules') return errors;
  }
  const queryErrors = [];
  walkBody(program.query, tree, true, (call, message) => {
    queryErrors.push({ code: CODES.type, message, seq: call._seq ?? 0 });
  }, true);
  return queryErrors;
}
