// L020-base-virtual: Virtual over base documents: base data and rules under one path, merged (OPA's evalTree in
// v1/topdown/eval.go). Its row is in DESIGN.md "Leaves".
//
// A ref into `data` that ends at a node above the rules is the document of both: the base document there with the
// values of the rules below merged into it, at any depth, the base document's value standing where the two are not
// both objects. A ref that goes on from such a node with a segment that is not ground takes the keys of both, the
// base document's first, and each key is walked on as if it had been written in the segment's place. All else is the
// evaluation core's.

import { Env } from '../core/env.js';
import { evaluate, intercept, match } from '../core/eval.js';
import { bareNames } from '../core/iteration.js';
import { defineHook } from '../core/registry.js';
import './base-virtual/conflicts.js';
import { childOf, constant, documentAt, keysOf, stepBase } from './base-virtual/documents.js';
import './base-virtual/refs.js';

defineHook('merge', (base, node, ctx) => documentAt(node, base, Env.of(ctx)));

const PATTERNS = new Set(['Var', 'ArrayTerm', 'ObjectTerm', 'SetTerm']);
const isOpen = (part, env) => PATTERNS.has(part.kind) && bareNames([part]).some((name) => !env.isBound(name));

// The [key, env] pairs the segment `part` takes over the node and the base document it stands under.
function* keysTaken(part, node, base, env) {
  if (!isOpen(part, env)) {
    yield* evaluate(part, env);
    return;
  }
  for (const key of keysOf(base, node)) {
    for (const bound of match(part, key, env)) yield [key, bound];
  }
}

// The key a segment holds before anything is evaluated, or undefined.
function groundKey(part, env) {
  if (part.kind === 'Scalar') return part.value;
  return part.kind === 'Var' ? env.lookup(part.name) : undefined;
}

function* walkOn(ref, depth, node, base, env) {
  const before = ref.path.slice(0, depth).map((part) => constant(groundKey(part, env)));
  const after = ref.path.slice(depth + 1);
  for (const [key, bound] of keysTaken(ref.path[depth], node, base, env)) {
    yield* evaluate({ ...ref, path: [...before, constant(key), ...after] }, bound);
  }
}

intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  let node = env.ctx.program.tree;
  let base = env.ctx.data;
  for (let depth = 0; depth < ref.path.length; depth += 1) {
    if (node === undefined || node.rules !== null) return next();
    const key = groundKey(ref.path[depth], env);
    if (key === undefined) return walkOn(ref, depth, node, base, env);
    node = childOf(node, key);
    base = stepBase(base, key);
  }
  return node === undefined || node.rules !== null ? next() : [[documentAt(node, base, env), env]];
});
