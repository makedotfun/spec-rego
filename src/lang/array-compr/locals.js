// Comprehension-local declaration order (see vars.js): the locals stage reads a reference before a
// comprehension-local declaration as a capture; OPA refuses it when no enclosing scope declares the name
// before the comprehension (`var x referenced above`). The walk follows module and literal order, carrying
// the declarations each scope has made before the point reached.

import { walk } from '../../core/ast-walk.js';
import { CODES, regoError } from '../../core/errors.js';
import { compareStrings } from '../../core/value.js';
import { patternVars } from '../../compiler/modules/safety.js';
import { assignRhsRefsOf, domainRefsOf, eqBoundVars, literalOutputs, readRefsOf } from './refs.js';
import { declarationsOf, declaredInside } from './vars.js';
import { bodyVars, termVars, preDeclAt } from './reads.js';

import { assignRefsOf, comprehensionsIn, headTermsOf, patternSetOf } from './kinds.js';

// The locals stage reads a reference before a comprehension-local declaration as a capture; OPA refuses it
// when no enclosing scope declares the name before the comprehension (`var x referenced above`).
export const orderedModules = (modules) => modules
  .map((mod, i) => [mod, i])
  .sort((a, b) => compareStrings(`module-${a[1]}.rego`, `module-${b[1]}.rego`))
  .map(([mod]) => mod);

// A comprehension scope's locals errors, collected with their source-order keys: a reference before
// a declaration (at the declaration), a declaration clash, an unused `some` or `every` name.
export function comprLocalsCollect(node, outerDecls, tree, keyPrefix, candidates) {
  const innerDecls = new Set([...outerDecls, ...declaredInside(node)]);
  const innerNodes = [...headTermsOf(node), ...node.body];
  const usageExtra = new Set();
  for (const head of headTermsOf(node)) termVars(head, usageExtra);
  let ord = 0;
  for (const head of headTermsOf(node)) {
    for (const nested of comprehensionsIn([head])) {
      comprLocalsCollect(nested, innerDecls, tree, [...keyPrefix, -1, ord], candidates);
      ord += 1;
    }
  }
  const reported = new Set();
  for (const name of declaredInside(node)) {
    if (outerDecls.has(name)) continue;
    const at = preDeclAt(node, name);
    if (at < 0) continue;
    let declIndex = -1;
    node.body.forEach((literal, i) => {
      if (declIndex < 0 && declarationsOf(literal).has(name)) declIndex = i;
    });
    candidates.push({
      bad: { above: name },
      key: [...keyPrefix, declIndex],
      compr: true,
      rename: { body: node.body, name, fromIndex: declIndex, headTerms: headTermsOf(node) },
    });
    reported.add(name);
  }
  collectBodyLocals(node.body, outerDecls, tree, new Set(), keyPrefix, usageExtra, candidates, true, reported, innerNodes);
}

function checkTermsLocals(terms, decls, tree, keyPrefix, candidates) {
  let ord = 0;
  for (const node of comprehensionsIn(terms)) {
    comprLocalsCollect(node, decls, tree, [...keyPrefix, ord], candidates);
    ord += 1;
  }
  return null;
}

function assignTargetsOf(literal) {
  const out = new Set();
  if (literal.kind === 'Expr') {
    const term = literal.term;
    if (term.kind === 'Call' && term.target?.kind === 'builtin' && term.target.name === 'assign') {
      const vars = [];
      patternVars(term.args[0], vars);
      for (const name of vars) out.add(name);
    }
  }
  return out;
}

// A declaration over a name already declared in the scope: OPA's `declared above` for a `some`
// declaration, `assigned above` for a second assignment. Returns the error, or null.
function declarationClash(literal, assigned, declared) {
  for (const name of assignTargetsOf(literal)) {
    if (assigned.has(name)) return regoError(CODES.compile, `var ${name} assigned above`);
    if (declared.has(name)) return regoError(CODES.compile, `var ${name} declared above`);
  }
  for (const name of declarationsOf(literal)) {
    if (assignTargetsOf(literal).has(name)) continue;
    if (assigned.has(name) || declared.has(name)) return regoError(CODES.compile, `var ${name} declared above`);
  }
  return null;
}

function checkLiteralLocals(literal, decls, tree, keyPrefix, candidates, comprScope, scopeNodes) {
  const comprDecls = new Set([...decls, ...literalOutputs(literal, tree), ...eqBoundVars(literal, decls)]);
  for (const modifier of literal.with ?? []) checkTermsLocals([modifier.value], comprDecls, tree, keyPrefix, candidates);
  if (literal.kind === 'Expr') checkTermsLocals([literal.term], comprDecls, tree, keyPrefix, candidates);
  else if (literal.kind === 'SomeIn') checkTermsLocals([literal.domain], comprDecls, tree, keyPrefix, candidates);
  else if (literal.kind === 'Every') {
    checkTermsLocals([literal.domain], comprDecls, tree, keyPrefix, candidates);
    collectBodyLocals(literal.body, new Set([...decls, ...patternSetOf(literal)]), tree, patternSetOf(literal), [...keyPrefix, 0], patternSetOf(literal), candidates, comprScope, new Set(), literal.body);
  } else if (literal.kind === 'And' || literal.kind === 'Or') {
    collectBodyLocals(literal.left, decls, tree, new Set(), [...keyPrefix, 0], new Set(), candidates, comprScope, new Set(), scopeNodes);
    collectBodyLocals(literal.right, decls, tree, new Set(), [...keyPrefix, 1], new Set(), candidates, comprScope, new Set(), scopeNodes);
  }
}

// A `some` or `every` name nothing in its scope uses, as OPA's locals walk reaches it: query and
// comprehension scopes report it there; a rule body's safety walk reports it instead.
function unusedOf(literal, usage) {
  if (literal.kind === 'Some') {
    for (const v of literal.vars) {
      if (v.comprUnused !== undefined) return { unused: v.comprUnused };
      if (!/^_\$\d+$/.test(v.name) && !usage.has(v.name)) return { unused: v.name };
    }
  }
  if (literal.kind === 'Every') {
    const used = new Set();
    walk(literal.body, (node) => {
      if (node.kind === 'Var') used.add(node.name);
      return true;
    });
    const patternNodes = [];
    walk([literal.key, literal.value].filter((term) => term !== null && term !== undefined), (node) => {
      if (node.kind === 'Var') patternNodes.push(node);
      return true;
    });
    for (const node of patternNodes) {
      if (node.comprUnused !== undefined) return { unused: node.comprUnused };
      if (!/^_\$\d+$/.test(node.name) && !used.has(node.name)) return { unused: node.name };
    }
  }
  return null;
}

function declIndexes(body) {
  const declIndex = new Map();
  const readDeclIndex = new Map();
  body.forEach((literal, i) => {
    for (const name of declarationsOf(literal)) {
      if (!declIndex.has(name)) declIndex.set(name, i);
      if (literal.kind !== 'SomeIn' && !readDeclIndex.has(name)) readDeclIndex.set(name, i);
    }
  });
  return { declIndex, readDeclIndex };
}

function progressDecls(literal, decls, assigned, declared, tree) {
  for (const name of assignTargetsOf(literal)) {
    assigned.add(name);
    declared.add(name);
  }
  for (const name of declarationsOf(literal)) {
    declared.add(name);
    decls.add(name);
  }
  for (const name of literalOutputs(literal, tree)) decls.add(name);
  for (const name of eqBoundVars(literal, decls)) decls.add(name);
}

function aboveCandidates(literal, i, declIndex, readDeclIndex, decls, reported, body, keyPrefix, comprScope, tree, candidates) {
  const push = (name, index) => {
    reported.add(name);
    candidates.push({
      bad: { above: name },
      key: [...keyPrefix, index],
      compr: comprScope,
      rename: { body, name, fromIndex: index },
    });
  };
  const scan = (names, index, atOrAfter) => {
    for (const name of names) {
      const at = index.get(name);
      if (at !== undefined && (atOrAfter ? at >= i : at > i) && !decls.has(name) && !reported.has(name)) push(name, at);
    }
  };
  scan(assignRefsOf(literal), declIndex, false);
  scan(readRefsOf(literal, tree), readDeclIndex, true);
  scan(domainRefsOf(literal), declIndex, false);
  scan(assignRhsRefsOf(literal), declIndex, false);
}

function collectBodyLocals(body, outerDecls, tree, ownDecls, keyPrefix, usageExtra, candidates, comprScope, reported = new Set(), scopeNodes = body) {
  const decls = new Set(outerDecls);
  const assigned = new Set(ownDecls);
  const declared = new Set(ownDecls);
  // An assignment before a declaration is a reference above it, a `some … in` pattern's included; a
  // read before a `some … in` declaration is safety's to reorder (`[xs.age] != v; some v in xs` is
  // safe), so reads answer only to assignment and bare-`some` declarations.
  const { declIndex, readDeclIndex } = declIndexes(body);
  const usage = new Set(usageExtra);
  bodyVars(body, usage);
  for (let i = 0; i < body.length; i++) {
    const literal = body[i];
    aboveCandidates(literal, i, declIndex, readDeclIndex, decls, reported, body, keyPrefix, comprScope, tree, candidates);
    const clash = declarationClash(literal, assigned, declared);
    if (clash !== null) {
      const clashName = /var (\S+) (?:assigned|declared) above/.exec(clash.message)?.[1];
      candidates.push({
        bad: { clash: clash.message },
        key: [...keyPrefix, i],
        compr: comprScope,
        rename: clashName === undefined ? undefined : { body, name: clashName, fromIndex: i },
      });
    }
    checkLiteralLocals(literal, decls, tree, [...keyPrefix, i], candidates, comprScope, scopeNodes);
    const unused = unusedOf(literal, usage);
    if (unused !== null) {
      candidates.push({
        bad: unused,
        key: literal.kind === 'Every' ? [...keyPrefix, i, 0, 0] : [...keyPrefix, i],
        compr: comprScope,
      });
    }
    progressDecls(literal, decls, assigned, declared, tree);
  }
}

/** Every locals error of the program's rules (part 'rules') or query (part 'query'), with source-order keys. */
export function localsCandidates(program, part) {
  const candidates = [];
  if (part === 'query') {
    collectBodyLocals(program.query, new Set(), program.tree, new Set(), [], new Set(), candidates, false);
    return candidates;
  }
  orderedModules(program.modules).forEach((mod, modIndex) => {
    mod.rules.forEach((rule, ruleIndex) => {
      for (let link = rule; link !== null; link = link.else) {
        const decls = new Set();
        for (const arg of link.args ?? []) {
          const vars = [];
          patternVars(arg, vars);
          for (const name of vars) decls.add(name);
        }
        const prefix = [modIndex, ruleIndex];
        collectBodyLocals(link.body, decls, program.tree, decls, prefix, new Set(), candidates, false);
        checkTermsLocals([...link.ref.path, link.key, link.value].filter((t) => t !== null && t !== undefined),
          new Set([...decls, ...bodyDecls(link.body)]), program.tree, [...prefix, -1], candidates);
      }
    });
  });
  return candidates;
}

function bodyDecls(body) {
  const out = new Set();
  for (const literal of body) for (const name of declarationsOf(literal)) out.add(name);
  return out;
}

