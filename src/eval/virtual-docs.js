// L019-virtual-docs: Virtual documents, package extents, variables in refs over the rule tree,
// and dynamic dispatch (DESIGN.md "Rules and documents").

import { writtenKey } from '../compiler/modules.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, ruleOf } from '../core/registry.js';
import { compare, equal, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { ruleSetValue } from './eval/rules.js';

const CONFLICT_MSG = 'object keys must be unique';

function nodeDoc(node, ctx) {
  if (node.rules !== null) {
    if (node.rules.kind === 'function') return undefined;
    if (node.rules.kind === 'object') {
      if (ctx.cache.has(node.rules)) return ctx.cache.get(node.rules);
      const entry = ruleOf('object');
      const val = entry?.value ? entry.value(node.rules, ctx) : ruleSetValue(node.rules, ctx);
      ctx.cache.set(node.rules, val);
      return val;
    }
    return ruleSetValue(node.rules, ctx);
  }
  return extentOfNode(node, ctx);
}

/** Extent of a rule-tree node: an object of every non-function child document in compare() order. */
function extentOfNode(node, ctx) {
  const pairs = [];
  for (const child of node.children.values()) {
    const doc = nodeDoc(child, ctx);
    if (doc !== undefined) pairs.push([child.key, doc]);
  }
  return objectOf(pairs);
}

function mergeTop(base, ext) {
  if (isObject(base) && isObject(ext)) {
    const out = new Map(base.entries().map(([k, v]) => [keyOf(k), [k, v]]));
    for (const [k, v] of ext.entries()) {
      const id = keyOf(k);
      const prev = out.get(id)?.[1];
      const merged = isObject(prev) && isObject(v) ? v : (isObject(v) && v.size === 0 ? prev : v);
      out.set(id, [k, merged]);
    }
    return objectOf(out.values());
  }
  return isObject(ext) && ext.size === 0 ? base : ext;
}

function* walkObjRule(node, base, path, idx, env) {
  const seg = path[idx];
  const objEntry = ruleOf('object');
  if (idx < path.length && objEntry?.lookup && !(seg.kind === 'Var' && !env.isBound(seg.name))) {
    for (const [k, e] of evaluate(seg, env)) {
      const hit = objEntry.lookup(node.rules, k, e.ctx);
      const child = node.children.get(writtenKey(k));
      if (hit === undefined) {
        yield* walkDataVirtual(path, idx + 1, child, base !== undefined ? baseStep(base, k) : undefined, e);
        continue;
      }
      const cv = child !== undefined ? nodeDoc(child, e.ctx) : undefined;
      if (cv !== undefined && !equal(hit, cv)) throw regoError(CODES.evalConflict, CONFLICT_MSG);
      yield* walkWithStep(hit, path, idx + 1, e, valueStep);
    }
    return;
  }
  const whole = nodeDoc(node, env.ctx);
  if (whole !== undefined) yield* walkWithStep(whole, path, idx, env, valueStep);
}

function* walkUnboundPkg(node, base, path, idx, env) {
  const name = path[idx].name;
  if (base !== undefined && node.path.length > 0) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (base === undefined) {
    for (const child of node.children.values()) {
      if (child.rules !== null && child.rules.kind === 'function') continue;
      yield* walkDataVirtual(path, idx + 1, child, undefined, env.bind(name, child.key));
    }
    return;
  }
  const byId = new Map();
  if (isObject(base)) {
    for (const [k, v] of base.entries()) byId.set(keyOf(k), { key: k, child: undefined, baseChild: v });
  }
  for (const child of node.children.values()) {
    if (child.rules !== null && child.rules.kind === 'function') continue;
    const id = keyOf(child.key);
    const prev = byId.get(id);
    if (prev !== undefined) {
      prev.child = child;
      prev.key = child.key;
    } else {
      byId.set(id, { key: child.key, child, baseChild: undefined });
    }
  }
  for (const item of [...byId.values()].sort((a, b) => compare(a.key, b.key))) {
    yield* walkDataVirtual(path, idx + 1, item.child, item.baseChild, env.bind(name, item.key));
  }
}

function* stepPkgChild(node, base, path, idx, env) {
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    yield* walkUnboundPkg(node, base, path, idx, env);
    return;
  }
  for (const [key, nextEnv] of evaluate(seg, env)) {
    const subNode = node.children.get(writtenKey(key));
    const subBase = base === undefined ? undefined : baseStep(base, key);
    yield* walkDataVirtual(path, idx + 1, subNode, subBase, nextEnv);
  }
}

function* walkDataVirtual(path, idx, node, base, env) {
  if (node === undefined) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (node.rules !== null) {
    if (node.rules.kind === 'object') {
      yield* walkObjRule(node, base, path, idx, env);
      return;
    }
    const rv = nodeDoc(node, env.ctx);
    if (rv !== undefined) yield* walkWithStep(rv, path, idx, env, valueStep);
    return;
  }
  if (idx === path.length) {
    const ext = extentOfNode(node, env.ctx);
    yield [base !== undefined ? mergeTop(base, ext) : ext, env];
    return;
  }
  yield* stepPkgChild(node, base, path, idx, env);
}

function* evalRefVirtual(node, env, next) {
  if (node.head.kind === 'Var' && node.head.name === 'data' && !env.isBound('data')) {
    yield* walkDataVirtual(node.path, 0, env.ctx.program.tree, env.ctx.data, env);
    return;
  }
  yield* next();
}

defineHook('extent', extentOfNode);
intercept('node', 'Ref', evalRefVirtual);
