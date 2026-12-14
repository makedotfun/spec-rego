// Mutable document trie and scoped evaluation for L018-ref-heads rules (`p[q].r := v`, `p[q] contains r`,
// merged with static `complete`, `set`, `object`, and nested `ref` children).

import { Env } from '../../core/env.js';
import { CODES, RegoError, regoError } from '../../core/errors.js';
import { evalBody } from '../../core/eval.js';
import { ruleOf } from '../../core/registry.js';
import { headValues } from '../../core/rule-values.js';
import { refPathText } from '../../core/text.js';
import { equal, keyOf, objectOf, setOf } from '../../core/value.js';
import { valueStep } from '../../eval/eval/lookup.js';
import { ruleSetValue } from '../../eval/eval/rules.js';

const CONFLICT = 'object keys must be unique';
const activeStacks = new WeakMap();
const objectValueCaches = new WeakMap();

class MutableObj {
  constructor() {
    this.map = new Map();
  }
}

class MutableSet {
  constructor() {
    this.items = [];
  }
}

export function firstDynamicIndex(path) {
  for (let i = 0; i < path.length; i += 1) {
    if (path[i].kind !== 'Scalar') return i;
  }
  return path.length;
}

export function isContainsRule(rule) {
  const last = rule.ref.path.length > 0 ? rule.ref.path[rule.ref.path.length - 1] : null;
  return rule.key !== null && rule.key !== last;
}

function isBuiltinEvalError(err) {
  return err instanceof RegoError && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);
}

function runGuarded(ctx, fn) {
  try {
    fn();
  } catch (err) {
    if (!isBuiltinEvalError(err)) throw err;
    ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
  }
}

function materialize(val) {
  if (val instanceof MutableObj) {
    const pairs = [];
    for (const [k, child] of val.map.values()) pairs.push([k, materialize(child)]);
    return objectOf(pairs);
  }
  if (val instanceof MutableSet) return setOf(val.items);
  return val;
}

function descendForWrite(root, pathKeys) {
  let cur = root;
  for (let i = 0; i < pathKeys.length - 1; i += 1) {
    const k = pathKeys[i];
    const id = keyOf(k);
    const entry = cur.map.get(id);
    if (entry === undefined) {
      const child = new MutableObj();
      cur.map.set(id, [k, child]);
      cur = child;
    } else if (entry[1] instanceof MutableObj) {
      cur = entry[1];
    } else {
      throw regoError(CODES.evalConflict, CONFLICT);
    }
  }
  return cur;
}

function insertPath(root, pathKeys, kind, val) {
  const parent = descendForWrite(root, pathKeys);
  const lastKey = pathKeys[pathKeys.length - 1];
  const id = keyOf(lastKey);
  const existing = parent.map.get(id);
  if (kind === 'set') {
    if (existing === undefined) {
      const s = new MutableSet();
      s.items.push(val);
      parent.map.set(id, [lastKey, s]);
    } else if (existing[1] instanceof MutableSet) {
      existing[1].items.push(val);
    } else {
      throw regoError(CODES.evalConflict, CONFLICT);
    }
    return;
  }
  if (existing === undefined) {
    parent.map.set(id, [lastKey, val]);
  } else if (!equal(materialize(existing[1]), val)) {
    throw regoError(CODES.evalConflict, CONFLICT);
  }
}

function isCompatible(pathKeys, filterKeys) {
  const n = Math.min(pathKeys.length, filterKeys.length);
  for (let i = 0; i < n; i += 1) {
    if (!equal(pathKeys[i], filterKeys[i])) return false;
  }
  return true;
}

function cachedObjectValue(rs, ctx) {
  let map = objectValueCaches.get(ctx);
  if (map === undefined) {
    map = new Map();
    objectValueCaches.set(ctx, map);
  }
  if (map.has(rs)) return map.get(rs);
  const objImpl = ruleOf('object');
  const val = typeof objImpl?.value === 'function' ? objImpl.value(rs, ctx) : ruleSetValue(rs, ctx);
  map.set(rs, val);
  return val;
}

function evalDynamicRule(rule, prefixLen, root, prefixKeys, filterKeys, ctx) {
  const tail = rule.ref.path.slice(prefixLen);
  const contains = isContainsRule(rule);
  runGuarded(ctx, () => {
    for (const env of evalBody(rule.body, Env.of(ctx))) {
      runGuarded(ctx, () => {
        if (contains) {
          for (const vals of headValues([...tail, rule.key], env)) {
            const fullPath = [...prefixKeys, ...vals.slice(0, tail.length)];
            if (isCompatible(fullPath, filterKeys)) insertPath(root, fullPath, 'set', vals[tail.length]);
          }
        } else if (rule.value === null) {
          for (const vals of headValues(tail, env)) {
            const fullPath = [...prefixKeys, ...vals];
            if (isCompatible(fullPath, filterKeys)) insertPath(root, fullPath, 'value', true);
          }
        } else {
          for (const vals of headValues([...tail, rule.value], env)) {
            const fullPath = [...prefixKeys, ...vals.slice(0, tail.length)];
            if (isCompatible(fullPath, filterKeys)) insertPath(root, fullPath, 'value', vals[tail.length]);
          }
        }
      });
    }
  });
}

function evalDynamicRules(node, root, prefixKeys, filterKeys, ctx) {
  for (const rule of node.rules.rules) {
    const prefixLen = firstDynamicIndex(rule.ref.path);
    evalDynamicRule(rule, prefixLen, root, prefixKeys, filterKeys, ctx);
  }
}

function mergeStaticObjectChild(child, childPath, root, filterKeys, ctx) {
  const obj = cachedObjectValue(child.rules, ctx);
  if (obj === undefined) return;
  for (const [k, v] of obj.entries()) {
    const full = [...childPath, k];
    if (isCompatible(full, filterKeys)) insertPath(root, full, 'value', v);
  }
}

function mergeStaticRuleChild(child, childPath, root, filterKeys, ctx) {
  const kind = child.rules.kind;
  if (kind === 'function') return;
  if (kind === 'ref') {
    evalDynamicRules(child, root, childPath, filterKeys, ctx);
    mergeStaticChildren(child, root, childPath, filterKeys, ctx);
    return;
  }
  if (kind === 'object') {
    mergeStaticObjectChild(child, childPath, root, filterKeys, ctx);
    return;
  }
  if (kind === 'set') {
    const s = ruleSetValue(child.rules, ctx);
    if (s !== undefined) for (const elem of s.values()) insertPath(root, childPath, 'set', elem);
    return;
  }
  const v = ruleSetValue(child.rules, ctx);
  if (v !== undefined) insertPath(root, childPath, 'value', v);
}

function mergeStaticChildren(node, root, prefixKeys, filterKeys, ctx) {
  for (const child of node.children.values()) {
    const childPath = [...prefixKeys, child.key];
    if (!isCompatible(childPath, filterKeys)) continue;
    if (child.rules !== null) mergeStaticRuleChild(child, childPath, root, filterKeys, ctx);
    else mergeStaticChildren(child, root, childPath, filterKeys, ctx);
  }
}

function computeFilterKeys(node, queryKeys) {
  let limit = queryKeys.length;
  for (const rule of node.rules.rules) {
    const tailLen = rule.ref.path.length - firstDynamicIndex(rule.ref.path);
    if (!isContainsRule(rule) && tailLen < limit) limit = tailLen;
  }
  let cur = node;
  for (let d = 0; d < limit - 1 && cur !== undefined; d += 1) {
    const child = cur.children.get(keyOf(queryKeys[d]));
    if (child === undefined) break;
    if (child.rules !== null && child.rules.kind === 'complete') {
      limit = d + 1;
      break;
    }
    cur = child;
  }
  return queryKeys.slice(0, limit);
}

function withRecursionGuard(rs, ctx, run) {
  const stack = activeStacks.get(ctx) ?? [];
  if (!activeStacks.has(ctx)) activeStacks.set(ctx, stack);
  if (stack.includes(rs)) {
    const loop = stack.slice(stack.indexOf(rs)).concat(rs).map((s) => refPathText(s.path));
    throw regoError(CODES.recursion, `rule ${loop[0]} is recursive: ${loop.join(' -> ')}`);
  }
  stack.push(rs);
  try {
    return run();
  } finally {
    stack.pop();
  }
}

export function evalRefWhole(node, ctx) {
  return withRecursionGuard(node.rules, ctx, () => {
    const root = new MutableObj();
    evalDynamicRules(node, root, [], [], ctx);
    mergeStaticChildren(node, root, [], [], ctx);
    return materialize(root);
  });
}

export function lookupRefPath(node, queryKeys, ctx) {
  if (queryKeys.length === 0) return evalRefWhole(node, ctx);
  return withRecursionGuard(node.rules, ctx, () => {
    const filterKeys = computeFilterKeys(node, queryKeys);
    const root = new MutableObj();
    evalDynamicRules(node, root, [], filterKeys, ctx);
    mergeStaticChildren(node, root, [], filterKeys, ctx);
    let cur = root;
    for (let i = 0; i < queryKeys.length; i += 1) {
      if (cur === undefined) return undefined;
      if (cur instanceof MutableObj) cur = cur.map.get(keyOf(queryKeys[i]))?.[1];
      else cur = valueStep(materialize(cur), queryKeys[i]);
    }
    return cur === undefined ? undefined : materialize(cur);
  });
}
