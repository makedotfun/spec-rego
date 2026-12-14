// L019-virtual-docs: Virtual documents and extent (DESIGN.md "Rules and documents"): enumerating mixed base
// and virtual children, nested subpackages and ref heads lazily so undefined rules omit and sibling conflicts
// are not triggered when stepping into a named key. Its row is in DESIGN.md "Leaves".

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { num } from '../core/number.js';
import { defineHook } from '../core/registry.js';
import { isArray, isObject, isSet, keyOf } from '../core/value.js';
import { baseStep } from './eval/lookup.js';
import { extentOf } from './eval/rules.js';

function* baseEntries(base) {
  if (base === undefined) return;
  if (isArray(base)) {
    for (let i = 0; i < base.length; i++) yield [num(i), base[i]];
  } else if (isObject(base)) {
    yield* base;
  } else if (isSet(base)) {
    for (const item of base) yield [item, item];
  }
}

const scalar = (value) => ({ kind: 'Scalar', value, text: '' });
const delegated = new WeakSet();

function hasDynamicSegment(path, env) {
  for (const seg of path) {
    if (seg.kind === 'Var' && !env.isBound(seg.name)) return true;
    if (seg.kind !== 'Scalar' && seg.kind !== 'Var') return true;
  }
  return false;
}

function* emitChild(ref, prefix, keyVal, restIdx, e) {
  const nextRef = { ...ref, path: [...prefix, scalar(keyVal), ...ref.path.slice(restIdx)] };
  yield* evaluate(nextRef, e);
}

function* delegateResolved(ref, prefix, restIdx, e) {
  const nextRef = { ...ref, path: [...prefix, ...ref.path.slice(restIdx)] };
  delegated.add(nextRef);
  yield* evaluate(nextRef, e);
}

function* stepVirtual(ref, idx, node, base, env, prefix, next) {
  if (node?.rules?.kind === 'function') return;
  if (node === undefined || node.rules !== null || idx === ref.path.length) {
    if (idx === 0) yield* next();
    else yield* delegateResolved(ref, prefix, idx, env);
    return;
  }
  const seg = ref.path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    const nested = [...node.children.values()].some((c) => c.rules === null && c.children.size > 0);
    if (base === undefined && !nested) {
      if (idx === 0) yield* next();
      else yield* delegateResolved(ref, prefix, idx, env);
      return;
    }
    const seen = new Set();
    for (const [bKey] of baseEntries(base)) {
      seen.add(keyOf(bKey));
      yield* emitChild(ref, prefix, bKey, idx + 1, env.bind(seg.name, bKey));
    }
    for (const child of node.children.values()) {
      if (child.rules?.kind === 'function' || seen.has(keyOf(child.key))) continue;
      seen.add(keyOf(child.key));
      yield* emitChild(ref, prefix, child.key, idx + 1, env.bind(seg.name, child.key));
    }
    return;
  }
  for (const [kVal, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(kVal));
    const nextBase = base !== undefined ? baseStep(base, kVal) : undefined;
    yield* stepVirtual(ref, idx + 1, child, nextBase, e, [...prefix, scalar(kVal)], next);
  }
}

function evalVirtualRef(ref, env, next) {
  if (delegated.has(ref)) return next();
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  if (!hasDynamicSegment(ref.path, env)) return next();
  return stepVirtual(ref, 0, env.ctx.program.tree, env.ctx.data, env, [], next);
}

defineHook('extent', extentOf);
intercept('node', 'Ref', evalVirtualRef);
