// Compile checks for L036-interpolation, run through the compiler's stage reviews: OPA
// refuses an assignment to a template string, a head template variable no body occurrence
// declares, and a bare package function called inside a rule argument's template (its
// resolution there never reaches the package), while a call inside a template part is no
// call in a rule argument at all. Each check throws OPA's error for its case; the reviews
// run them at the stages OPA's own order puts them before.

import { mapChildren } from '../../core/ast.js';
import { catalogueEntry } from '../../core/catalogue.js';
import { CODES, regoError } from '../../core/errors.js';
import { nodeAt } from '../../core/rule-tree.js';
import { resolveArgTemplates } from './resolve-args.js';
import { aliasesOf, collectVars, elseChain, patternVarsDeep, visit } from './walk.js';
import { argShadowCheck, argUnsafeCheck } from './safety.js';

// The variables a term declares by occurring in it outside a template's parts: a template
// part's own variables declare nothing there, but a part that is a bare variable occurs as
// that variable.
const declVarsOf = (node, out) => collectVars(node, out, true);

function bodyDeclVars(body, out, someOut) {
  for (const lit of body ?? []) {
    if (lit.kind === 'Some') {
      for (const v of lit.vars) someOut.push(v.name);
      continue;
    }
    if (lit.kind === 'Every') {
      declVarsOf(lit.domain, out);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      bodyDeclVars(lit.left, out, someOut);
      bodyDeclVars(lit.right, out, someOut);
    } else if (lit.kind === 'SomeIn') {
      declVarsOf(lit.domain, out);
      patternVarsDeep(lit.key, out);
      patternVarsDeep(lit.value, out);
    } else {
      declVarsOf(lit.term, out);
    }
    for (const mod of lit.with ?? []) declVarsOf(mod.value, out);
  }
}

// The variables of a template's parts that need a declaration: every part variable but a
// part that is itself a bare variable, which declares itself by occurring.
function partVarsNeedingDecl(node, out) {
  if (node === null || typeof node !== 'object') return;
  if (node.kind === 'Template') {
    for (const part of node.parts) {
      if (typeof part === 'string' || part.kind === 'Var') continue;
      collectVars(part, out);
    }
    return;
  }
  mapChildren(node, (child) => {
    partVarsNeedingDecl(child, out);
    return child;
  });
}

function throwUndeclared(name) {
  throw regoError(CODES.compile, `var ${name.startsWith('_$') ? '_' : name} is undeclared`);
}

// A template part's variables must be declared in the scope the template stands in: a
// head's by the arguments and the body's occurrences outside template parts, a body's by
// those and its `some` declarations too. An argument's part variables are its pattern
// variables, declared there.
function checkVarsDeclared(vars, known) {
  for (const name of vars) if (!known.has(name)) throwUndeclared(name);
}

function checkRuleDeclared(rule) {
  const declared = new Set();
  const argVars = [];
  for (const arg of rule.args ?? []) patternVarsDeep(arg, argVars);
  for (const name of argVars) declared.add(name);
  for (const link of elseChain(rule)) {
    const occ = [];
    const someVars = [];
    bodyDeclVars(link.body, occ, someVars);
    const headKnown = new Set([...declared, ...occ]);
    const headVars = [];
    for (const seg of link.ref?.path ?? []) partVarsNeedingDecl(seg, headVars);
    partVarsNeedingDecl(link.key, headVars);
    partVarsNeedingDecl(link.value, headVars);
    checkVarsDeclared(headVars, headKnown);
    const bodyVars = [];
    for (const lit of link.body ?? []) partVarsNeedingDecl(lit, bodyVars);
    checkVarsDeclared(bodyVars, new Set([...headKnown, ...someVars]));
  }
}

function undeclaredCheck(program) {
  for (const module of program.modules) {
    for (const rule of module.rules ?? []) checkRuleDeclared(rule);
  }
  const queryKnown = new Set();
  const queryOcc = [];
  const querySome = [];
  bodyDeclVars(program.query, queryOcc, querySome);
  for (const name of [...queryOcc, ...querySome]) queryKnown.add(name);
  const queryVars = [];
  for (const lit of program.query ?? []) partVarsNeedingDecl(lit, queryVars);
  checkVarsDeclared(queryVars, queryKnown);
}

function isAssignCall(term) {
  if (term?.kind !== 'Call') return false;
  return term.target?.name === 'assign' || (term.fn?.kind === 'Ref' && term.fn.text === 'assign');
}

function holdsTemplate(node) {
  let found = false;
  visit(node, (n) => {
    if (n.kind === 'Template') found = true;
  });
  return found;
}

function assignCheck(program) {
  const scan = (node) => {
    visit(node, (n) => {
      if (n.kind === 'Expr' && isAssignCall(n.term) && holdsTemplate(n.term.args[0])) {
        throw regoError(CODES.compile, 'cannot assign to templatestring');
      }
    });
  };
  for (const module of program.modules) for (const rule of module.rules ?? []) scan(rule);
  for (const lit of program.query ?? []) scan(lit);
}

const BARE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function bareFunctionOf(call, module) {
  const fn = call.fn;
  if (fn?.kind !== 'Ref' || !BARE_NAME.test(fn.text ?? '')) return null;
  if (catalogueEntry(fn.text) !== undefined) return null;
  if (aliasesOf(module).has(fn.text)) return null;
  if (call.target?.kind === 'function') {
    const pkg = (module.package?.path ?? []).map((s) => s.value);
    const path = call.target.path;
    const inPackage = path.length === pkg.length + 1 && pkg.every((s, i) => path[i] === s) && path[pkg.length] === fn.text;
    return inPackage ? fn.text : null;
  }
  return call.target == null ? fn.text : null;
}

function argCallCheck(program) {
  let bare = null;
  let outside = false;
  const walk = (node, inside, module) => {
    if (node === null || typeof node !== 'object') return;
    if (node.kind === 'Template') {
      for (const part of node.parts) if (typeof part !== 'string') walk(part, true, module);
      return;
    }
    if (node.kind === 'Call') {
      if (!inside) outside = true;
      else if (bare === null) bare = bareFunctionOf(node, module);
    }
    mapChildren(node, (child) => {
      walk(child, inside, module);
      return child;
    });
  };
  for (const module of program.modules) {
    for (const rule of module.rules ?? []) for (const arg of rule.args ?? []) walk(arg, false, module);
  }
  return { bare, outside };
}

// A call in a template part stands in term position, where OPA allows no output argument:
// a builtin or function call with one argument past its arity is OPA's arity mismatch
// there, as it is for any term-position call the type checker lets through.
function partCallArityCheck(program) {
  const checkCall = (call) => {
    if (call.target?.kind === 'builtin') {
      const arity = catalogueEntry(call.target.name)?.arity;
      if (arity !== undefined && call.args.length === arity + 1) {
        throw regoError(CODES.type, `${call.target.name}: arity mismatch`);
      }
    } else if (call.target?.kind === 'function') {
      const ruleSet = nodeAt(program.tree, call.target.path)?.rules;
      const arity = ruleSet?.rules[0]?.args?.length ?? ruleSet?.default?.args?.length;
      if (arity !== undefined && call.args.length === arity + 1) {
        throw regoError(CODES.type, `function data.${call.target.path.join('.')} has arity ${arity}, got ${call.args.length} arguments`);
      }
    }
  };
  const scanPart = (node) => {
    visit(node, (n) => {
      if (n.kind === 'Call') checkCall(n);
    });
  };
  const scan = (node) => {
    visit(node, (n) => {
      if (n.kind === 'Template') for (const part of n.parts) if (typeof part !== 'string') scanPart(part);
    });
  };
  for (const module of program.modules) for (const rule of module.rules ?? []) scan(rule);
  for (const lit of program.query ?? []) scan(lit);
}

const EARLY_STAGES = new Set(['modules', 'locals', 'declarations', 'functions', 'safety', 'recursion', 'types']);

/** The stage review: OPA's template checks at the stages they precede, and template-part calls let through. */
export function templateReview(name, error, program) {
  if (name === 'functions' && error.errors?.every((e) => e.message === 'rule arguments cannot contain calls')) {
    const { bare, outside } = argCallCheck(program);
    if (bare !== null) throw regoError(CODES.type, `undefined function ${bare}`);
    if (!outside) return true;
    return false;
  }
  if (EARLY_STAGES.has(name)) runChecks(program);
  return false;
}

function runChecks(program) {
  assignCheck(program);
  undeclaredCheck(program);
  argShadowCheck(program);
  argUnsafeCheck(program);
  partCallArityCheck(program);
}

/** The finishing check: the same refusals when every stage passed. */
export function templateFinish(program) {
  resolveArgTemplates(program);
  runChecks(program);
}
