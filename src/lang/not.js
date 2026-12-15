// L021-not: Negation: `not expr` and `not { body }`, undefined as true (DESIGN.md "Leaves" and "Evaluation").
// A negated literal holds exactly when its inner literal (or body) has no env: undefined and false both make it
// hold, any success makes it fail, and it binds nothing. Errors from inside propagate, as OPA reports them; a
// non-strict builtin error is undefined inside, so the negation holds.
//
// The core's fallback negation refuses every call and `false`, so this leaf stands in front of it
// (core/eval.js intercept). It also gives the parser the explicit-body form, and reorders a body the way OPA's
// safety pass does for negation: a negated literal runs after the literals that bind the variables it mentions,
// wherever they were written, so `not a = 1; a := 2` is safe and checked against a = 2.

import { treeNodeAt } from '../compiler/modules.js';
import { runChecks } from '../compiler/modules/checks.js';
import { collectBodyLocals, resolveBody } from '../compiler/modules/resolve.js';
import { afterStages, onStageError } from '../core/compile.js';
import { CODES, RegoError } from '../core/errors.js';
import { evalBody, evalLiteral, intercept } from '../core/eval.js';
import { defineNode, defineSyntax } from '../core/registry.js';

function parseNot(p, start) {
  if (p.at('{')) {
    p.next();
    const body = p.parseBody('}');
    return { kind: 'Not', text: p.text(start), body, negated: false, with: [] };
  }
  const inner = p.parseLiteral();
  if (inner.kind !== 'Expr' || inner.negated) p.fail('expected expression after "not"');
  return { ...inner, negated: true, text: p.text(start) };
}

defineSyntax('literal', 'not', parseNot);

function holds(literal, env) {
  const inner = { ...literal, negated: false };
  const it = evalLiteral(inner, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  return any;
}

function* evalNot(literal, env) {
  if (literal.kind === 'Not') yield* evalNotBody(literal, env);
  else if (!holds(literal, env)) yield env;
}

intercept('literal', 'Not', evalNot);

function* evalNotBody(literal, env) {
  const it = evalBody(literal.body, env)[Symbol.iterator]();
  const any = !it.next().done;
  it.return?.();
  if (!any) yield env;
}

defineNode('Not', evalNotBody);

// ---- variable names a term or literal mentions, and the ones a literal binds ----

const ROOT_NAMES = new Set(['data', 'input']);

function varsIn(node, out) {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const item of node) varsIn(item, out);
    return out;
  }
  if (node.kind === 'Var' && !ROOT_NAMES.has(node.name) && !node.name.startsWith('_$')) out.add(node.name);
  for (const [key, value] of Object.entries(node)) {
    if (node.kind === 'Call' && key === 'fn') continue;
    varsIn(value, out);
  }
  return out;
}

function patternVars(term, out) {
  if (term === null || typeof term !== 'object') return out;
  if (term.kind === 'Var') out.add(term.name);
  else if (term.kind === 'ArrayTerm' || term.kind === 'SetTerm') {
    for (const item of term.items) patternVars(item, out);
  } else if (term.kind === 'ObjectTerm') {
    for (const [, value] of term.entries) patternVars(value, out);
  }
  return out;
}

function boundBy(literal) {
  const out = new Set();
  if (literal.negated || literal.kind === 'Not') return out;
  if (literal.kind === 'SomeIn') {
    if (literal.key) patternVars(literal.key, out);
    patternVars(literal.value, out);
  } else if (literal.kind === 'Expr' && literal.term?.kind === 'Call') {
    const name = literal.term.target?.kind === 'builtin' ? literal.term.target.name
      : literal.term.infix === ':=' ? 'assign' : literal.term.infix === '=' ? 'eq' : null;
    if (name === 'assign') patternVars(literal.term.args[0], out);
    else if (name === 'eq') {
      patternVars(literal.term.args[0], out);
      patternVars(literal.term.args[1], out);
    } else if (literal.term.args.length > 0) {
      patternVars(literal.term.args[literal.term.args.length - 1], out);
    }
  } else if (literal.kind === 'Expr' && literal.term?.kind === 'Ref') {
    for (const seg of literal.term.path) if (seg.kind === 'Var') out.add(seg.name);
  }
  return out;
}

const isBody = (node) => Array.isArray(node) && node.length > 0
  && node.every((lit) => lit !== null && typeof lit === 'object' && 'negated' in lit && 'with' in lit);

// Move each negated literal after the literals of its body that bind the variables it mentions.
function reorderBody(body) {
  for (let i = 0; i < body.length; i += 1) {
    const lit = body[i];
    if (!lit.negated && lit.kind !== 'Not') continue;
    const mentioned = varsIn(lit.kind === 'Not' ? lit.body : lit.term, new Set());
    let target = i;
    for (let j = i + 1; j < body.length; j += 1) {
      if ([...boundBy(body[j])].some((name) => mentioned.has(name))) target = j;
    }
    if (target > i) {
      body.splice(i, 1);
      body.splice(target, 0, lit);
      i -= 1;
    }
  }
}

function walkBodies(node, seen) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (isBody(node)) reorderBody(node);
  for (const value of Object.values(node)) walkBodies(value, seen);
}

function reorderProgram(program) {
  walkBodies(program.modules, new Set());
  walkBodies(program.query, new Set());
}

// A variable mentioned inside `not { … }` must be bound outside it or inside it; nothing binds across the
// negation. The modules stage checks the plain `not expr` form; the explicit body is this leaf's to check.
function checkNotBodies(body, outerBound) {
  const bound = new Set(outerBound);
  for (const lit of body) for (const name of boundBy(lit)) bound.add(name);
  for (const lit of body) {
    if (lit.kind === 'Not') {
      const innerBound = new Set(bound);
      for (const inner of lit.body) {
        if (inner.kind === 'Some') for (const v of inner.vars) innerBound.add(v.name);
        else if (!(inner.kind === 'Expr' && inner.term?.kind === 'Call'
          && (inner.term.target?.name === 'eq' || inner.term.infix === '='))) {
          for (const name of boundBy(inner)) innerBound.add(name);
        }
      }
      for (const name of varsIn(lit.body, new Set())) {
        if (!innerBound.has(name)) {
          throw new RegoError([{ code: CODES.unsafeVar, message: `var ${name} is unsafe` }]);
        }
      }
      checkNotBodies(lit.body, bound);
    } else if (lit.kind === 'Every') {
      checkNotBodies(lit.body, bound);
    }
  }
}

// The modules stage resolves every body it knows; the explicit `not { … }` body is this leaf's, so resolve it
// here with the same context (package rules, import aliases, locals) before anything reads it.
function resolveNotBodies(node, ctx, seen) {
  if (node === null || typeof node !== 'object' || seen.has(node)) return;
  seen.add(node);
  if (node.kind === 'Not' && Array.isArray(node.body)) {
    node.body = resolveBody(node.body, ctx);
    const locals = new Set(ctx.locals);
    collectBodyLocals(node.body, locals);
    resolveNotBodies(node.body, { ...ctx, locals }, seen);
    return;
  }
  for (const value of Object.values(node)) resolveNotBodies(value, ctx, seen);
}

function resolveProgram(program) {
  const pkgRules = new Map();
  for (const mod of program.modules) {
    const key = JSON.stringify(mod.package.path.map((seg) => String(seg.value)));
    if (!pkgRules.has(key)) pkgRules.set(key, new Set());
    for (const rule of mod.rules) pkgRules.get(key).add(rule.ref.head.name);
  }
  for (const mod of program.modules) {
    const aliases = new Map();
    for (const imp of mod.imports ?? []) {
      if (imp.path.head.name !== 'data') continue;
      const last = imp.path.path[imp.path.path.length - 1];
      const name = imp.alias ?? (typeof last?.value === 'string' ? last.value : null);
      if (name !== null && !aliases.has(name)) aliases.set(name, { ref: imp.path, text: imp.text });
    }
    const key = JSON.stringify(mod.package.path.map((seg) => String(seg.value)));
    const ctx = {
      tree: program.tree, lookupNode: treeNodeAt, pkgScalars: mod.package.path,
      pkgRules: pkgRules.get(key) ?? new Set(), locals: new Set(), aliases,
    };
    for (const rule of mod.rules) {
      const locals = new Set();
      for (const arg of rule.args ?? []) patternVars(arg, locals);
      collectBodyLocals(rule.body, locals);
      resolveNotBodies(rule, { ...ctx, locals }, new Set());
    }
  }
  const queryCtx = {
    tree: program.tree, lookupNode: treeNodeAt, pkgScalars: [], pkgRules: new Set(),
    locals: new Set(), aliases: new Map(),
  };
  resolveNotBodies(program.query, queryCtx, new Set());
}

function checkProgram(program) {
  reorderProgram(program);
  resolveProgram(program);
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      const bound = new Set();
      for (const arg of rule.args ?? []) patternVars(arg, bound);
      for (let r = rule; r !== null && r !== undefined; r = r.else) checkNotBodies(r.body, bound);
    }
  }
  checkNotBodies(program.query, new Set());
}

afterStages(checkProgram);

// The modules stage calls a variable unsafe when the literal binding it stands after the negation that mentions
// it; OPA reorders instead. Reorder, then let the stage's own checks judge the program as reordered.
onStageError((name, error, program) => {
  if (name !== 'modules' || error?.code !== CODES.unsafeVar || program.tree === null) return false;
  reorderProgram(program);
  runChecks(program.modules, program.tree, program.query);
  return true;
});
