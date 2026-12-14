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

// Finds the first step where a `data` ref meets an unbound variable on an internal (rule-free) tree node
// alongside base entries or nested virtual nodes; returns null when the standard lookup already handles it.
function* findVirtualUnbound(path, idx, node, base, env, prefix) {
  if (node === undefined || node.rules !== null || idx === path.length) return null;
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    const nested = [...node.children.values()].some((c) => c.rules === null && c.children.size > 0);
    if (base !== undefined || nested) return { idx, node, base, env, prefix };
    return null;
  }
  for (const [kVal, e] of evaluate(seg, env)) {
    const child = node.children.get(writtenKey(kVal));
    const nextBase = base !== undefined ? baseStep(base, kVal) : undefined;
    const hit = yield* findVirtualUnbound(path, idx + 1, child, nextBase, e, [...prefix, scalar(kVal)]);
    if (hit !== null) return hit;
  }
  return null;
}

function* evalResolved(ref, prefix, idx, keyVal, e) {
  const path = [...prefix, scalar(keyVal), ...ref.path.slice(idx + 1)];
  yield* evaluate({ ...ref, path }, e);
}

function evalVirtualRef(ref, env, next) {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  const state = { hit: null };
  function* probe() {
    state.hit = yield* findVirtualUnbound(ref.path, 0, env.ctx.program.tree, env.ctx.data, env, []);
  }
  const gen = probe();
  const first = gen.next();
  if (first.done && state.hit === null) return next();
  return runVirtual(ref, env, next);
}

function* runVirtual(ref, env, next) {
  const hit = yield* findVirtualUnbound(ref.path, 0, env.ctx.program.tree, env.ctx.data, env, []);
  if (hit === null) {
    yield* next();
    return;
  }
  const { idx, node, base, env: atEnv, prefix } = hit;
  const seg = ref.path[idx];
  const seen = new Set();
  for (const child of node.children.values()) {
    seen.add(keyOf(child.key));
    yield* evalResolved(ref, prefix, idx, child.key, atEnv.bind(seg.name, child.key));
  }
  for (const [bKey] of baseEntries(base)) {
    if (seen.has(keyOf(bKey))) continue;
    yield* evalResolved(ref, prefix, idx, bKey, atEnv.bind(seg.name, bKey));
  }
}

defineHook('extent', extentOf);
intercept('node', 'Ref', evalVirtualRef);
