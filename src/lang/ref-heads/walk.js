// Reading a ref into `data` whose path reaches a general ref head
// (L018-ref-heads): ground segments become the demand the document is filtered
// to, a segment that must be evaluated extends the demand with each of its
// keys, and a variable or pattern segment iterates the document the demand
// before it settled. A ref that reaches no ref head is the evaluation core's.

import { writtenKey } from '../../compiler/modules.js';
import { evaluate, match } from '../../core/eval.js';
import { entriesOf } from '../../core/rule-values.js';
import { compare, keyOf } from '../../core/value.js';
import { baseStep, valueStep, walkWithStep } from '../../eval/eval/lookup.js';
import { ensureRefCache } from './cache.js';
import { plainOf } from './doc.js';
import { docAtNode } from './evaluate.js';

const subtreeHasRef = new WeakMap();

function hasRefBelow(node) {
  if (!subtreeHasRef.has(node)) {
    const own = node.rules !== null && node.rules.rules.some((rule) => rule.kind === 'ref');
    subtreeHasRef.set(node, own || [...node.children.values()].some(hasRefBelow));
  }
  return subtreeHasRef.get(node);
}

function groundKey(seg, env) {
  if (seg.kind === 'Scalar') return seg.value;
  if (seg.kind === 'Var' && env.isBound(seg.name)) return env.lookup(seg.name);
  return undefined;
}

function reachesRef(ref, env) {
  let node = env.ctx.program.tree;
  if (node === undefined || node === null) return false;
  for (const seg of ref.path) {
    if (hasRefBelow(node) && node.rules !== null) return true;
    const key = groundKey(seg, env);
    if (key === undefined) break;
    const child = node.children.get(writtenKey(key));
    if (child === undefined) break;
    node = child;
  }
  return hasRefBelow(node);
}

function nodeAtDemand(tree, demand) {
  let node = tree;
  for (const key of demand) {
    node = node?.children.get(writtenKey(key));
    if (node === undefined) return undefined;
  }
  return node;
}

function valueAtDemand(doc, demand) {
  let value = doc === undefined ? undefined : plainOf(doc);
  for (const key of demand) {
    if (value === undefined) return undefined;
    value = valueStep(value, key);
  }
  return value;
}

function patternVars(term, env, out) {
  if (term === null || typeof term !== 'object') return out;
  if (term.kind === 'Var' && !env.isBound(term.name)) out.push(term.name);
  if (term.items) term.items.forEach((item) => patternVars(item, env, out));
  if (term.entries) term.entries.flat().forEach((part) => patternVars(part, env, out));
  return out;
}

const isPattern = (seg, env) => (seg.kind === 'Var' && !env.isBound(seg.name))
  || patternVars(seg, env, []).length > 0;

function* walkPlain(value, path, at, env) {
  if (value === undefined) return;
  if (at === path.length) {
    yield [value, env];
    return;
  }
  const seg = path[at];
  if (isPattern(seg, env)) {
    for (const [key, next] of entriesOf(value)) {
      for (const e of match(seg, key, env)) yield* walkPlain(next, path, at + 1, e);
    }
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    yield* walkPlain(valueStep(value, key), path, at + 1, e);
  }
}

// A variable segment over a node holding nested packages iterates the base
// document only, as the evaluation core reads it until virtual documents land;
// a ref head below the node makes its extent this leaf's to iterate instead.
function baseOnly(ref, at, demand, env) {
  const node = nodeAtDemand(env.ctx.program.tree, demand);
  if (node === undefined || node.rules !== null || hasRefBelow(node)) return null;
  const nested = [...node.children.values()].some((child) => child.rules === null && child.children.size > 0);
  let base = env.ctx.data;
  for (const key of demand) base = base === undefined ? undefined : baseStep(base, key);
  return base !== undefined || nested ? walkWithStep(base, ref.path, at, env, baseStep) : null;
}

// The keys an extent node offers a variable segment: its children's and the
// base document's, in compare order. Each is then read under its own demand,
// so a conflict under one key is not seen while reading another.
function extentKeys(node, demand, env) {
  const keys = new Map();
  for (const child of node.children.values()) keys.set(keyOf(child.key), child.key);
  let base = env.ctx.data;
  for (const key of demand) base = base === undefined ? undefined : baseStep(base, key);
  if (base !== undefined) {
    for (const [key] of entriesOf(base)) if (!keys.has(keyOf(key))) keys.set(keyOf(key), key);
  }
  return [...keys.values()].sort(compare);
}

function* walkDemand(ref, at, demand, env) {
  let index = at;
  const wanted = [...demand];
  while (index < ref.path.length) {
    const key = groundKey(ref.path[index], env);
    if (key === undefined) break;
    wanted.push(key);
    index += 1;
  }
  if (index === ref.path.length) {
    const doc = docAtNode(env.ctx.program.tree, env.ctx.data, wanted, env.ctx, false);
    const value = valueAtDemand(doc, wanted);
    if (value !== undefined) yield [value, env];
    return;
  }
  const seg = ref.path[index];
  if (isPattern(seg, env)) {
    if (seg.kind === 'Var') {
      const base = baseOnly(ref, index, wanted, env);
      if (base !== null) {
        yield* base;
        return;
      }
      const node = nodeAtDemand(env.ctx.program.tree, wanted);
      if (node !== undefined && node.rules === null && hasRefBelow(node)) {
        for (const key of extentKeys(node, wanted, env)) {
          yield* walkDemand(ref, index + 1, [...wanted, key], env.bind(seg.name, key));
        }
        return;
      }
    }
    const doc = docAtNode(env.ctx.program.tree, env.ctx.data, wanted, env.ctx, false);
    yield* walkPlain(valueAtDemand(doc, wanted), ref.path, index, env);
    return;
  }
  for (const [key, e] of evaluate(seg, env)) {
    yield* walkDemand(ref, index + 1, [...wanted, key], e);
  }
}

/** Evaluates `ref` when its path reaches a ref head, else as `next` does. */
export function evalRef(ref, env, next) {
  ensureRefCache(env.ctx);
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  if (!reachesRef(ref, env)) return next();
  return walkDemand(ref, 0, [], env);
}
