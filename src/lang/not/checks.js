// The checks and resolution a `not { … }` block needs beyond the core's, for L021-not: the compile checks
// over the spelled program (the core walks no `Not` body), resolving a block's body, and the wildcard a
// negation leaves unsafe.

import { checkCalls } from '../../compiler/modules/calls.js';
import { checkRefs } from '../../compiler/modules/refs.js';
import { collectBodyLocals, collectBoundNames, resolveBody } from '../../compiler/modules/resolve.js';
import { checkUnsafe } from '../../compiler/modules/safety.js';
import { compileErrors } from '../../core/errors.js';
import { copyOf } from '../../core/respell.js';
import { nodeAt } from '../../core/rule-tree.js';
import { hoistedTerms } from './hoist.js';
import { spellProgram, visitLiteral, visitProgram } from './program.js';
import { isNegated, isWildcard } from './vars.js';

const COMPREHENSIONS = new Set(['ArrayCompr', 'SetCompr', 'ObjectCompr']);

/**
 * The compile checks over the spelled program, in the core's family order, as a RegoError or null. The core
 * checks walk no `Not` body and no comprehension inside a negation, so a program they accept may still be
 * one OPA refuses there; this is asked once they have passed.
 */
export function spelledCheckError(program) {
  const copy = { modules: copyOf(program.modules), query: copyOf(program.query), tree: program.tree };
  resolveBlocks(copy);
  spellProgram(copy);
  const families = [
    (errors) => checkCalls(copy.modules, copy.tree, copy.query, errors, 'targets'),
    (errors) => checkUnsafe(copy.modules, copy.tree, copy.query, errors),
    (errors) => checkCalls(copy.modules, copy.tree, copy.query, errors, 'kinds'),
    (errors) => checkRefs(copy.modules, copy.tree, copy.query, errors),
  ];
  for (const run of families) {
    const errors = [];
    run(errors);
    if (errors.length > 0) return compileErrors(errors);
  }
  return null;
}

// Whether a body holds a `not { … }` block or a negated literal with a comprehension in it: the constructs
// the core checks do not walk, whose spelled checks must still be asked.
export function needsSpelledChecks(program) {
  let found = false;
  const scanTerm = (term) => {
    if (!term || typeof term !== 'object' || found) return;
    if (COMPREHENSIONS.has(term.kind)) found = true;
    for (const value of Object.values(term)) {
      if (Array.isArray(value)) value.flat().forEach(scanTerm);
      else scanTerm(value);
    }
  };
  visitProgram(program, (body) => {
    for (const lit of body) {
      if (lit.kind === 'Not') found = true;
      else if (isNegated(lit) && lit.kind === 'Expr') scanTerm(lit.term);
    }
  });
  return found;
}

// Resolves every `not { … }` body in the program: package rule references and call targets inside it, which
// the modules stage left unresolved because it walks no `Not` body.
export function resolveBlocks(program) {
  const pkgRulesOf = (mod) => {
    const pkg = mod.package.path.map((seg) => seg.value).join('/');
    const names = new Set();
    for (const other of program.modules) {
      if (other.package.path.map((seg) => seg.value).join('/') === pkg) {
        for (const rule of other.rules) names.add(rule.ref.head.name);
      }
    }
    return names;
  };
  const aliasesOf = (mod) => {
    const aliases = new Map();
    for (const imp of mod.imports ?? []) {
      if (imp.path.head.name !== 'data') continue;
      const last = imp.path.path[imp.path.path.length - 1];
      const name = imp.alias ?? (typeof last?.value === 'string' ? last.value : null);
      if (name !== null && !aliases.has(name)) aliases.set(name, { ref: imp.path, text: imp.text });
    }
    return aliases;
  };
  const resolveInBody = (body, ctx) => {
    const locals = new Set(ctx.locals);
    collectBodyLocals(body, locals);
    for (const lit of body) {
      if (lit.kind === 'Not') {
        lit.body = resolveBody(lit.body, { ...ctx, locals });
        resolveInBody(lit.body, { ...ctx, locals });
      } else {
        visitLiteral(lit, new Set(), program.tree, (nested) => resolveInBody(nested, { ...ctx, locals }));
      }
    }
  };
  for (const mod of program.modules) {
    const base = {
      tree: program.tree,
      lookupNode: nodeAt,
      pkgScalars: mod.package.path,
      pkgRules: pkgRulesOf(mod),
      aliases: aliasesOf(mod),
      locals: new Set(),
    };
    const walkRule = (rule) => {
      const locals = new Set();
      for (const arg of rule.args ?? []) collectBoundNames(arg, locals);
      resolveInBody(rule.body, { ...base, locals });
      if (rule.else) walkRule(rule.else);
    };
    for (const rule of mod.rules) walkRule(rule);
  }
}

// A wildcard in a negated term, outside a dynamic subterm (where it iterates outside the negation) and
// outside a comprehension: OPA's `var _ is unsafe`. The core unsafe check passes over every wildcard.
function wildcardInTerm(term, hoisted) {
  if (!term || typeof term !== 'object' || typeof term.kind !== 'string') return false;
  if (hoisted.has(term) || COMPREHENSIONS.has(term.kind)) return false;
  if (term.kind === 'Var') return isWildcard(term.name);
  if (term.kind === 'Ref') {
    const head = term.head.kind === 'Var' ? false : wildcardInTerm(term.head, hoisted);
    return head || term.path.some((seg) => wildcardInTerm(seg, hoisted));
  }
  const parts = term.args ?? term.items ?? term.parts ?? [];
  const entries = term.entries ?? [];
  return parts.some((part) => typeof part !== 'string' && wildcardInTerm(part, hoisted))
    || entries.flat().some((part) => wildcardInTerm(part, hoisted));
}

/** Whether some negated literal leaves a wildcard unsafe. */
export function wildcardUnsafe(program) {
  let found = false;
  visitProgram(program, (body) => {
    for (const lit of body) {
      if (isNegated(lit) && lit.kind === 'Expr' && wildcardInTerm(lit.term, new Set(hoistedTerms(lit.term)))) {
        found = true;
      }
    }
  });
  return found;
}


/** Whether the program holds a negated literal at all. */
export function hasNegated(program) {
  let found = false;
  visitProgram(program, (body) => {
    if (body.some(isNegated)) found = true;
  });
  return found;
}
