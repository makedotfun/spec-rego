// Refs into `data` through the packages: the rule tree and the base document walked side by side.

import { evaluate, match } from '../../core/eval.js';
import { bareNames } from '../../core/iteration.js';
import { childOf } from '../../core/rule-tree.js';
import { entriesOf } from '../../core/rule-values.js';
import { compare, isSet, keyOf } from '../../core/value.js';
import { baseStep } from '../eval/lookup.js';
import { mergedWith, shownRoot } from './documents.js';

const constant = (value) => ({ kind: 'Scalar', value, text: '' });

// The key the segment `part` is known to be before anything runs, or undefined.
function knownKey(part, env) {
  if (part.kind === 'Scalar') return part.value;
  return part.kind === 'Var' ? env.lookup(part.name) : undefined;
}

// Whether the known keys that begin `path` lead to a rule, or out of the rule tree: such a ref is the core's.
function leavesPackages(path, tree, env) {
  let node = tree;
  for (const part of path) {
    const key = knownKey(part, env);
    if (key === undefined) return false;
    node = childOf(node, key);
    if (node === undefined || node.rules !== null) return true;
  }
  return false;
}

// Whether `part` is a variable, or a pattern of some, still to be bound by the keys it meets.
function isOpen(part, env) {
  return part.kind !== 'Ref' && part.kind !== 'Call' && !part.kind.endsWith('Compr')
    && bareNames([part]).some((name) => !env.isBound(name));
}

// The keys at one place of both documents: the base document's, then those of the rules alone, each in order.
function* keysOf(base, node) {
  const seen = new Set();
  for (const [key] of entriesOf(base)) {
    seen.add(keyOf(key));
    yield key;
  }
  const own = [...node.children.values()].map((child) => child.key).sort(compare);
  for (const key of own) if (!seen.has(keyOf(key))) yield key;
}

// Every [key, env] the segment `part` takes there.
function* steps(part, base, node, env) {
  if (!isOpen(part, env)) {
    yield* evaluate(part, env);
    return;
  }
  for (const key of keysOf(isSet(base) ? undefined : base, node)) {
    for (const bound of match(part, key, env)) yield [key, bound];
  }
}

// The [value, env] pairs of `ref` from the place its first keys, `keys`, lead to: `node` of the rule tree, which holds
// no rule, and `base` of the base document.
function* walk(ref, keys, node, base, env) {
  const depth = keys.length;
  const shown = depth === 0 ? shownRoot(base) : base;
  if (depth === ref.path.length) {
    yield [mergedWith(shown, node, env.ctx), env];
    return;
  }
  for (const [key, bound] of steps(ref.path[depth], shown, node, env)) {
    const child = childOf(node, key);
    const path = [...keys, key];
    if (child?.rules?.kind === 'function') continue;
    if (child !== undefined && child.rules === null) {
      yield* walk(ref, path, child, base === undefined ? undefined : baseStep(base, key), bound);
    } else {
      yield* evaluate({ ...ref, path: [...path.map(constant), ...ref.path.slice(path.length)] }, bound);
    }
  }
}

/** Stands in front of the evaluation of a ref (core/eval.js intercept): one into the packages of `data` is walked here. */
export function evalDataRef(ref, env, next) {
  const { program, data } = env.ctx;
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  return leavesPackages(ref.path, program.tree, env) ? next() : walk(ref, [], program.tree, data, env);
}
