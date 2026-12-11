// L021-not: resolving and checking `not { ... }` blocks (see not/safety.js for the rest).
//
// The modules stage's resolver never looks inside a `not` block, so a call there keeps
// `target: null` and evaluates to nothing. The finisher resolves each block's body with the
// same resolver and the rule's own context, so `not { 1 = 1 }` and `not { count(xs, n) }`
// evaluate like the same literals outside the block.
//
// The seed's safety check never looks inside a `not` block either, so a block that needs a
// variable it never binds — `not { z }` — would slip through. A block is a body of its own:
// check it alone, with the variables the enclosing body has already bound as its starting set.

import { compileErrors } from '../../core/errors.js';
import { treeNodeAt } from '../../compiler/modules.js';
import { collectBodyLocals, collectBoundNames, resolveBody } from '../../compiler/modules/resolve.js';
import { patternVars } from '../../compiler/modules/safety.js';
import { producedVars, unsafeErrorsOf } from './safety.js';

function moduleResolveCtx(mod, program) {
  const pkgKey = mod.package.path.map((s) => s.value).join('\u0000');
  const pkgRules = new Set();
  for (const m of program.modules) {
    if (m.package.path.map((s) => s.value).join('\u0000') !== pkgKey) continue;
    for (const rule of m.rules) {
      if (rule.ref.head.kind === 'Var') pkgRules.add(rule.ref.head.name);
    }
  }
  const aliases = new Map();
  for (const imp of mod.imports ?? []) {
    if (imp.path.head.name !== 'data') continue;
    const last = imp.path.path[imp.path.path.length - 1];
    const name = imp.alias ?? (typeof last?.value === 'string' ? last.value : null);
    if (name === null || aliases.has(name)) continue;
    aliases.set(name, { ref: imp.path, text: imp.text });
  }
  return {
    tree: program.tree,
    lookupNode: treeNodeAt,
    pkgScalars: mod.package.path,
    pkgRules,
    locals: new Set(),
    aliases,
  };
}

function resolveNotBodiesInBody(body, ctx) {
  for (const lit of body) {
    if (lit.kind === 'Not') {
      lit.body = resolveBody(lit.body, { ...ctx, locals: new Set(ctx.locals) });
      resolveNotBodiesInBody(lit.body, ctx);
    } else if (lit.kind === 'Every') {
      resolveNotBodiesInBody(lit.body, ctx);
    } else if (lit.kind === 'And' || lit.kind === 'Or') {
      resolveNotBodiesInBody(lit.left, ctx);
      resolveNotBodiesInBody(lit.right, ctx);
    }
  }
}

function resolveRuleNotBodies(rule, ctx) {
  const locals = new Set();
  if (rule.args) for (const a of rule.args) collectBoundNames(a, locals);
  collectBodyLocals(rule.body, locals);
  resolveNotBodiesInBody(rule.body, { ...ctx, locals });
  if (rule.else) resolveRuleNotBodies(rule.else, ctx);
}

export function resolveNotBodies(program) {
  for (const mod of program.modules) {
    const ctx = moduleResolveCtx(mod, program);
    for (const rule of mod.rules) resolveRuleNotBodies(rule, ctx);
  }
  resolveNotBodiesInBody(program.query, {
    tree: program.tree,
    lookupNode: treeNodeAt,
    pkgScalars: [],
    pkgRules: new Set(),
    locals: new Set(),
    aliases: new Map(),
  });
  return program;
}

function checkBlockBody(blockBody, outerProduced, tree) {
  const initial = [...outerProduced].filter(
    (name) => name !== 'data' && name !== 'input' && name !== '_' && !name.startsWith('$'),
  );
  const fakeRule = {
    args: initial.map((name) => ({ kind: 'Var', name })),
    body: blockBody,
    ref: { head: { kind: 'Var', name: '__fake__' }, path: [] },
    key: null,
    value: null,
    else: null,
  };
  const errors = unsafeErrorsOf({ modules: [{ package: { path: [] }, rules: [fakeRule] }], query: [], tree });
  if (errors.length > 0) throw compileErrors(errors);
}

export function checkNotBlockSafety(program) {
  const walk = (body, produced) => {
    for (const lit of body) {
      if (lit.kind === 'Not') {
        checkBlockBody(lit.body, produced, program.tree);
      } else if (lit.kind === 'Every') {
        const inner = new Set(produced);
        if (lit.key) collectBoundNames(lit.key, inner);
        collectBoundNames(lit.value, inner);
        walk(lit.body, inner);
      } else if (lit.kind === 'And' || lit.kind === 'Or') {
        const leftProd = new Set(produced);
        walk(lit.left, leftProd);
        const rightProd = new Set(produced);
        walk(lit.right, rightProd);
        const added = lit.kind === 'And'
          ? new Set([...leftProd, ...rightProd].filter((v) => !produced.has(v)))
          : new Set([...leftProd].filter((v) => rightProd.has(v) && !produced.has(v)));
        for (const v of added) produced.add(v);
      }
      for (const v of producedVars(lit)) produced.add(v);
    }
  };
  const walkRule = (rule) => {
    const initial = [];
    if (rule.args) for (const a of rule.args) patternVars(a, initial);
    walk(rule.body, new Set(initial));
    if (rule.else) walkRule(rule.else);
  };
  for (const mod of program.modules) {
    for (const rule of mod.rules) walkRule(rule);
  }
  walk(program.query, new Set());
}
