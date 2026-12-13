// Name and call resolution (L004-modules). A rule name used in its package
// becomes a ref of the rule's full path (data.<package>.<name>), unless it is
// a local of the body (a function arg, a `:=` target, a `some` var, or a
// builtin call's output argument). A call's `target` is set: {kind:
// 'builtin', name} when the catalogue holds its name, {kind: 'function',
// path} when the tree holds a function rule at its path, else null. Rules
// are resolved in place, so the tree's rule sets see the resolved rules.

import { catalogueEntry } from '../../core/catalogue.js';
import {
  addAll, collectBodyLocals, collectPatternVars, isRootName, ruleLocals,
  safetyPatternUses, safetyPatternVars, safetyTermBinders, safetyTermUses,
} from './locals.js';
import { groundPrefix, mapKey, treeNodeAt } from './tree.js';

/** A package's key text: its keys joined, each by mapKey. */
function packageKey(pkgKeys) {
  return pkgKeys.map((k) => mapKey(k)).join('\0');
}

/** The rule names of each package: a Map from the package's key text to a Set of names. */
function packageRuleNames(modules) {
  const byPackage = new Map();
  for (const mod of modules) {
    const key = packageKey(groundPrefix(mod.package));
    let names = byPackage.get(key);
    if (names === undefined) {
      names = new Set();
      byPackage.set(key, names);
    }
    for (const rule of mod.rules) names.add(rule.ref.head.name);
  }
  return byPackage;
}

/** The Ref of the rule `name` in the package `pkgKeys`: data.<package>.<name>. */
function ruleRef(name, pkgKeys) {
  const segments = [...pkgKeys, name];
  return {
    kind: 'Ref',
    head: { kind: 'Var', name: 'data', text: 'data' },
    path: segments.map((s) => ({ kind: 'Scalar', value: s, text: s })),
    text: `data.${segments.join('.')}`,
  };
}

/** A call's target from its resolved `fn`: a builtin, a function rule, or null. */
function callTarget(fn, tree) {
  if (fn.kind !== 'Ref' || fn.head.kind !== 'Var') return null;
  const segments = [fn.head.name];
  for (const s of fn.path) {
    if (s.kind !== 'Scalar' || typeof s.value !== 'string') return null;
    segments.push(s.value);
  }
  const name = segments.join('.');
  if (catalogueEntry(name) !== undefined) return { kind: 'builtin', name };
  if (fn.head.name === 'data') {
    const path = segments.slice(1);
    const node = treeNodeAt(tree, path);
    if (node !== undefined && node.rules !== null && node.rules.kind === 'function') return { kind: 'function', path };
  }
  return null;
}

/** A term with rule names resolved and call targets set. */
function resolveTerm(term, pkgKeys, ruleNames, locals, tree) {
  switch (term.kind) {
    case 'Var':
      if (ruleNames.has(term.name) && !locals.has(term.name)) return ruleRef(term.name, pkgKeys);
      return term;
    case 'Ref': {
      const path = term.path.map((s) => resolveTerm(s, pkgKeys, ruleNames, locals, tree));
      if (term.head.kind === 'Var' && ruleNames.has(term.head.name) && !locals.has(term.head.name)) {
        const base = ruleRef(term.head.name, pkgKeys);
        return {
          kind: 'Ref', head: base.head, path: [...base.path, ...path],
          text: base.text + term.text.slice(term.head.text.length),
        };
      }
      const head = term.head.kind === 'Var' ? term.head : resolveTerm(term.head, pkgKeys, ruleNames, locals, tree);
      return { ...term, head, path };
    }
    case 'Call': {
      const fn = resolveTerm(term.fn, pkgKeys, ruleNames, locals, tree);
      const args = term.args.map((a) => resolveTerm(a, pkgKeys, ruleNames, locals, tree));
      return { ...term, fn, args, target: callTarget(fn, tree) };
    }
    case 'ArrayTerm':
    case 'SetTerm':
      return { ...term, items: term.items.map((item) => resolveTerm(item, pkgKeys, ruleNames, locals, tree)) };
    case 'ObjectTerm':
      return {
        ...term,
        entries: term.entries.map(([k, v]) => [
          resolveTerm(k, pkgKeys, ruleNames, locals, tree),
          resolveTerm(v, pkgKeys, ruleNames, locals, tree),
        ]),
      };
    case 'ArrayCompr':
    case 'SetCompr':
      return {
        ...term,
        term: resolveTerm(term.term, pkgKeys, ruleNames, locals, tree),
        body: resolveBody(term.body, pkgKeys, ruleNames, locals, tree),
      };
    case 'ObjectCompr':
      return {
        ...term,
        key: resolveTerm(term.key, pkgKeys, ruleNames, locals, tree),
        value: resolveTerm(term.value, pkgKeys, ruleNames, locals, tree),
        body: resolveBody(term.body, pkgKeys, ruleNames, locals, tree),
      };
    case 'Template':
      return {
        ...term,
        parts: term.parts.map((part) => (typeof part === 'string' ? part : resolveTerm(part, pkgKeys, ruleNames, locals, tree))),
      };
    default:
      return term;
  }
}

/** A literal with rule names resolved and call targets set. */
function resolveLiteral(literal, pkgKeys, ruleNames, locals, tree) {
  if (literal.kind === 'Expr') {
    return {
      ...literal,
      term: resolveTerm(literal.term, pkgKeys, ruleNames, locals, tree),
      with: literal.with.map((w) => ({
        target: resolveTerm(w.target, pkgKeys, ruleNames, locals, tree),
        value: resolveTerm(w.value, pkgKeys, ruleNames, locals, tree),
      })),
    };
  }
  if (literal.kind === 'SomeIn') {
    return {
      ...literal,
      key: literal.key === null ? null : resolveTerm(literal.key, pkgKeys, ruleNames, locals, tree),
      value: resolveTerm(literal.value, pkgKeys, ruleNames, locals, tree),
      domain: resolveTerm(literal.domain, pkgKeys, ruleNames, locals, tree),
    };
  }
  if (literal.kind === 'Every') {
    return {
      ...literal,
      key: literal.key === null ? null : resolveTerm(literal.key, pkgKeys, ruleNames, locals, tree),
      value: resolveTerm(literal.value, pkgKeys, ruleNames, locals, tree),
      domain: resolveTerm(literal.domain, pkgKeys, ruleNames, locals, tree),
      body: resolveBody(literal.body, pkgKeys, ruleNames, locals, tree),
    };
  }
  if (literal.kind === 'And' || literal.kind === 'Or') {
    return {
      ...literal,
      left: resolveBody(literal.left, pkgKeys, ruleNames, locals, tree),
      right: resolveBody(literal.right, pkgKeys, ruleNames, locals, tree),
    };
  }
  return literal;
}

/** A body with rule names resolved and call targets set. */
function resolveBody(body, pkgKeys, ruleNames, locals, tree) {
  return body.map((literal) => resolveLiteral(literal, pkgKeys, ruleNames, locals, tree));
}

/** A rule with its names resolved and its calls' targets set, in place (its `else` chain too). */
function resolveRule(rule, pkgKeys, ruleNames, tree) {
  const locals = ruleLocals(rule);
  if (rule.value !== null) rule.value = resolveTerm(rule.value, pkgKeys, ruleNames, locals, tree);
  if (rule.key !== null) rule.key = resolveTerm(rule.key, pkgKeys, ruleNames, locals, tree);
  rule.body = resolveBody(rule.body, pkgKeys, ruleNames, locals, tree);
  let next = rule.else;
  while (next !== null) {
    const elseLocals = new Set();
    if (rule.args !== null) for (const arg of rule.args) collectPatternVars(arg, elseLocals);
    collectBodyLocals(next.body, elseLocals);
    if (next.value !== null) next.value = resolveTerm(next.value, pkgKeys, ruleNames, elseLocals, tree);
    next.body = resolveBody(next.body, pkgKeys, ruleNames, elseLocals, tree);
    next = next.else;
  }
}

/** Resolves every rule name and call target of the program (its rules and its query). */
export function resolveProgram(program) {
  const tree = program.tree;
  const byPackage = packageRuleNames(program.modules);
  for (const mod of program.modules) {
    const pkgKeys = groundPrefix(mod.package);
    const ruleNames = byPackage.get(packageKey(pkgKeys)) ?? new Set();
    for (const rule of mod.rules) resolveRule(rule, pkgKeys, ruleNames, tree);
  }
  const queryLocals = collectBodyLocals(program.query, new Set());
  program.query = resolveBody(program.query, [], new Set(), queryLocals, tree);
}

// The literal half of the modules stage's conservative safety check (see
// src/compiler/modules.js), over the resolved program above.

/** The unsafe variable uses of a `with` target: its segment Vars bind nothing. */
function withTargetUses(target, safe, ctx) {
  const uses = [];
  if (target.head.kind === 'Var') {
    const name = target.head.name;
    const known = isRootName(name) || ctx.roots.has(name) || safe.has(name) || catalogueEntry(name) !== undefined;
    if (!known) uses.push(name);
  } else uses.push(...safetyTermUses(target.head, safe, ctx));
  for (const segment of target.path) {
    if (segment.kind === 'Var') {
      if (!safe.has(segment.name)) uses.push(segment.name);
    } else uses.push(...safetyTermUses(segment, safe, ctx));
  }
  return uses;
}

/** The unsafe variable uses of a literal, in source order. */
export function safetyLiteralUses(literal, safe, ctx) {
  switch (literal.kind) {
    case 'Expr':
      return [
        ...safetyTermUses(literal.term, safe, ctx),
        ...literal.with.flatMap((w) => [...withTargetUses(w.target, safe, ctx), ...safetyTermUses(w.value, safe, ctx)]),
      ];
    case 'SomeIn':
      return [
        ...(literal.key === null ? [] : safetyPatternUses(literal.key, safe, ctx)),
        ...safetyPatternUses(literal.value, safe, ctx),
        ...safetyTermUses(literal.domain, safe, ctx),
      ];
    case 'Every': {
      const inner = new Set(safe);
      if (literal.key !== null) addAll(inner, safetyPatternVars(literal.key));
      addAll(inner, safetyPatternVars(literal.value));
      return [
        ...safetyTermUses(literal.domain, safe, ctx),
        ...literal.body.flatMap((innerLiteral) => safetyLiteralUses(innerLiteral, inner, ctx)),
      ];
    }
    case 'And':
    case 'Or':
      return [...literal.left, ...literal.right].flatMap((inner) => safetyLiteralUses(inner, safe, ctx));
    default:
      return [];
  }
}

/** The variables a literal can bind under `safe` for the rest of its body. */
function safetyLiteralBinders(literal, safe, ctx) {
  const binders = new Set();
  if (literal.kind === 'Expr') {
    if (!literal.negated) addAll(binders, safetyTermBinders(literal.term, safe, ctx));
    for (const w of literal.with) addAll(binders, safetyTermBinders(w.value, safe, ctx));
  } else if (literal.kind === 'SomeIn') {
    addAll(binders, safetyTermBinders(literal.domain, safe, ctx));
    const known = new Set([...safe, ...binders]);
    const domainUses = safetyTermUses(literal.domain, safe, ctx);
    if (domainUses.every((name) => known.has(name))) {
      if (literal.key !== null) addAll(binders, safetyPatternVars(literal.key));
      addAll(binders, safetyPatternVars(literal.value));
    }
  }
  return binders;
}

/** The variables a body can bind under `safe`. */
export function safetyBodyBinders(body, safe, ctx) {
  const binders = new Set();
  for (const literal of body) addAll(binders, safetyLiteralBinders(literal, safe, ctx));
  return binders;
}

/** `initial` closed under the binders `sources` finds, until nothing grows. */
export function safetyFixedPoint(initial, sources) {
  const safe = new Set(initial);
  for (let grew = true; grew;) {
    grew = false;
    for (const name of sources(safe)) {
      if (!safe.has(name)) {
        safe.add(name);
        grew = true;
      }
    }
  }
  return safe;
}

/** The local names a module's data/input imports bind. */
export function importRoots(mod) {
  const roots = new Set();
  for (const imp of mod.imports) {
    const head = imp.path.head.name;
    if (head !== 'data' && head !== 'input') continue;
    const last = imp.path.path[imp.path.path.length - 1];
    const local = imp.alias ?? (last?.kind === 'Scalar' ? last.value : head);
    if (typeof local === 'string' && local !== '_') roots.add(local);
  }
  return roots;
}
