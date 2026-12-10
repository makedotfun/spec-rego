import { RegoNumber, toBigInt } from '../../core/number.js';
import { RegoObject, RegoSet, objectOf } from '../../core/value.js';
import { evaluate, match } from '../../core/eval.js';
import { hookOf, ruleOf } from '../../core/registry.js';
import { treeKey } from '../../compiler/modules.js';

function indexOf(key, store) {
  const text = key instanceof RegoNumber ? key.text : store && typeof key === 'string' ? key : '';
  if (store) {
    if (key instanceof RegoNumber) return /[eE]/.test(text) ? null : toBigInt(key);
    if (!/^[+-]?(?:[0-9]+(?:\.0*)?|\.0+)$/.test(text)) return null;
    const integer = text.split('.')[0];
    return BigInt(['', '+', '-'].includes(integer) ? '0' : integer);
  }
  if (!text || /[eE]/.test(text)) return null;
  return toBigInt(key);
}

export function get(value, key, store = false) {
  if (value instanceof RegoObject) {
    if (!store) return value.get(key);
    if (key instanceof RegoNumber) return value.get(key.text);
    return typeof key === 'string' ? value.get(key) : undefined;
  }
  if (Array.isArray(value)) {
    const index = indexOf(key, store);
    return index !== null && index >= 0n && index < BigInt(value.length) ? value[Number(index)] : undefined;
  }
  if (value instanceof RegoSet && value.has(key)) return key;
  return undefined;
}

function keys(value) {
  if (value instanceof RegoObject) return value.keys();
  if (value instanceof RegoSet) return value.values();
  if (Array.isArray(value)) return value.map((_, i) => new RegoNumber(String(i)));
  return [];
}

function ruleValue(node, ctx) {
  const entry = ruleOf(node.rules.kind);
  return typeof entry === 'function' ? entry(node.rules, ctx) : entry.value(node.rules, ctx);
}

function document(node, base, ctx) {
  if (!node) return base;
  if (node.rules) return ruleValue(node, ctx);
  if (!node.children.size) return base ?? objectOf();
  const extent = hookOf('extent'), merge = hookOf('merge');
  if (hasRules(node)) {
    if (base !== undefined && merge) return merge(base, node, ctx);
    if (extent) return extent(node, ctx);
  }
  const pairs = base instanceof RegoObject ? [...base.entries()] : [];
  for (const child of node.children.values()) {
    const value = document(child, get(base, child.key, true), ctx);
    if (value !== undefined) pairs.push([child.key, value]);
  }
  return objectOf(pairs);
}

function hasRules(node) {
  return !!node.rules || [...node.children.values()].some(hasRules);
}

export function dataAt(path, env) {
  let node = env.ctx.program.tree, base = env.ctx.data, store = true;
  for (const key of path) {
    if (node?.rules) { base = ruleValue(node, env.ctx); node = null; store = false; }
    node = node?.children.get(treeKey(key));
    base = get(base, key, store);
  }
  return document(node, base, env.ctx);
}

function* walk(value, path, env, store, from = 0) {
  if (value === undefined) return;
  if (from === path.length) { yield [value, env]; return; }
  const term = path[from];
  if (term.kind === 'Var' && !env.isBound(term.name)) {
    for (const key of keys(value)) {
      for (const e of match(term, key, env)) yield* walk(get(value, key, store), path, e, store, from + 1);
    }
  } else {
    for (const [key, e] of evaluate(term, env)) yield* walk(get(value, key, store), path, e, store, from + 1);
  }
}

function* dataWalk(path, env, prefix = [], from = 0) {
  if (from === path.length) {
    const value = dataAt(prefix, env);
    if (value !== undefined) yield [value, env];
    return;
  }
  const term = path[from];
  if (term.kind === 'Var' && !env.isBound(term.name)) {
    for (const key of keys(dataAt(prefix, env))) {
      for (const e of match(term, key, env)) yield* dataWalk(path, e, [...prefix, key], from + 1);
    }
  } else {
    for (const [key, e] of evaluate(term, env)) yield* dataWalk(path, e, [...prefix, key], from + 1);
  }
}

export function* evalRef(term, env) {
  if (term.head.kind === 'Var' && term.head.name === 'data') { yield* dataWalk(term.path, env); return; }
  if (term.head.kind === 'Var' && term.head.name === 'input') {
    yield* walk(env.ctx.input, term.path, env, false); return;
  }
  for (const [value, e] of evaluate(term.head, env)) yield* walk(value, term.path, e, false);
}
