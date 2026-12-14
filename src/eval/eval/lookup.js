// Reference lookup helpers for L005-eval: value lookup, base data lookup and rule tree walking.

import { writtenKey } from '../../compiler/modules.js';
import { evaluate } from '../../core/eval.js';
import { ruleOf } from '../../core/registry.js';
import { isInteger, num, toBigInt } from '../../core/number.js';
import { isArray, isNumber, isObject, isSet, isString } from '../../core/value.js';
import { extentOf, mergeDocs, objectRuleLookup, ruleSetValue } from './rules.js';

const NO_EXP = /[eE]/;
const BASE_INT_STR = /^([+-]?)(?:([0-9]+)(?:\.0*)?|\.0+)$/;

function numberArrayIndex(key, len) {
  if (!isNumber(key) || NO_EXP.test(key.text) || !isInteger(key)) return -1;
  const idx = toBigInt(key);
  if (idx === null || idx < 0n || idx >= BigInt(len)) return -1;
  return Number(idx);
}

function stringArrayIndex(key, len) {
  const m = BASE_INT_STR.exec(key);
  if (m === null) return -1;
  const mag = BigInt(m[2] ?? '0');
  const idx = m[1] === '-' ? -mag : mag;
  if (idx < 0n || idx >= BigInt(len)) return -1;
  return Number(idx);
}

/** OPA ast.Value Get: used for input, rule values, locals and literals. */
export function valueStep(val, key) {
  if (isArray(val)) {
    const idx = numberArrayIndex(key, val.length);
    return idx >= 0 ? val[idx] : undefined;
  }
  if (isObject(val)) return val.get(key);
  if (isSet(val)) return val.has(key) ? key : undefined;
  return undefined;
}

/** OPA store path read: used for base documents under data. */
export function baseStep(val, key) {
  if (isArray(val)) {
    const nIdx = numberArrayIndex(key, val.length);
    if (nIdx >= 0) return val[nIdx];
    if (isString(key)) {
      const sIdx = stringArrayIndex(key, val.length);
      if (sIdx >= 0) return val[sIdx];
    }
    return undefined;
  }
  if (isObject(val)) {
    if (isString(key)) return val.get(key);
    if (isNumber(key)) return val.get(key.text);
    return undefined;
  }
  return undefined;
}

function* iterEntries(val) {
  if (isArray(val)) {
    for (let i = 0; i < val.length; i += 1) yield [num(i), val[i]];
  } else if (isObject(val)) {
    yield* val.entries();
  } else if (isSet(val)) {
    for (const item of val.values()) yield [item, item];
  }
}

export function* walkWithStep(val, path, idx, env, stepFn) {
  if (val === undefined) return;
  if (idx === path.length) {
    yield [val, env];
    return;
  }
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    for (const [k, nextVal] of iterEntries(val)) {
      yield* walkWithStep(nextVal, path, idx + 1, env.bind(seg.name, k), stepFn);
    }
    return;
  }
  for (const [k, e] of evaluate(seg, env)) {
    const nextVal = stepFn(val, k);
    if (nextVal !== undefined) yield* walkWithStep(nextVal, path, idx + 1, e, stepFn);
  }
}

function evalRuleValue(rs, ctx) {
  return ruleSetValue(rs, ctx);
}

function evalObjectLookup(rs, key, ctx) {
  return objectRuleLookup(rs, key, ctx);
}

// L018-ref-heads: the ref rule entry's lookup, when the leaf has landed (a seed stub has
// no lookup, and the whole-value path below then answers with its not-implemented error).
function refLookupEntry() {
  const entry = ruleOf('ref');
  return entry !== null && typeof entry === 'object' && typeof entry.lookup === 'function' ? entry : null;
}

function* walkChild(node, base, path, idx, k, e) {
  const child = node.children.get(writtenKey(k));
  const baseChild = base !== undefined ? baseStep(base, k) : undefined;
  yield* walkData(path, idx + 1, child, baseChild, e);
}

// One ground segment over a rule set that answers per key (`ref` and `object` kinds):
// a hit steps into its value, a miss steps into the tree node under that key.
function* walkRuleLookup(node, base, path, idx, env, lookup) {
  const seg = path[idx];
  for (const [k, e] of evaluate(seg, env)) {
    const hit = lookup(k, e.ctx);
    if (hit !== undefined) yield* walkWithStep(hit, path, idx + 1, e, valueStep);
    else yield* walkChild(node, base, path, idx, k, e);
  }
}

function* walkRuleNode(node, base, path, idx, env) {
  const rs = node.rules;
  if (rs.kind === 'ref' && idx < path.length) {
    const seg = path[idx];
    if (!(seg.kind === 'Var' && !env.isBound(seg.name))) {
      const entry = refLookupEntry();
      if (entry !== null) {
        yield* walkRuleLookup(node, base, path, idx, env, (k, ctx) => entry.lookup(rs, k, ctx));
        return;
      }
    }
  }
  if (rs.kind === 'object' && idx < path.length) {
    const seg = path[idx];
    if (!(seg.kind === 'Var' && !env.isBound(seg.name))) {
      yield* walkRuleLookup(node, base, path, idx, env, (k, ctx) => evalObjectLookup(rs, k, ctx));
      return;
    }
  }
  const ruleVal = evalRuleValue(rs, env.ctx);
  if (ruleVal !== undefined) yield* walkWithStep(ruleVal, path, idx, env, valueStep);
}

// A variable segment over a node without a rule set iterates the node's document: the base
// document merged under the virtual extent, as OPA does (a conflict on one branch then
// raises, and a clean branch yields its keys, base and virtual alike).
// L018-ref-heads: this is the path a variable query over a ref document's branches takes
// once the ground prefix is consumed (`data.test.p[k]` over `p.a`, `p.b.c`).
function* walkUnboundNext(node, base, path, idx, env) {
  const doc = base !== undefined ? mergeDocs(base, node, env.ctx) : extentOf(node, env.ctx);
  if (doc !== undefined) yield* walkWithStep(doc, path, idx, env, valueStep);
}

export function* walkData(path, idx, node, base, env) {
  if (node !== undefined && idx === path.length && node.rules === null) {
    const doc = base !== undefined ? mergeDocs(base, node, env.ctx) : extentOf(node, env.ctx);
    yield [doc, env];
    return;
  }
  const hasVirtual = node !== undefined && (node.rules !== null || node.children.size > 0);
  if (!hasVirtual) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (node.rules !== null) {
    yield* walkRuleNode(node, base, path, idx, env);
    return;
  }
  const atEnd = idx === path.length;
  const unboundNext = !atEnd && path[idx].kind === 'Var' && !env.isBound(path[idx].name);
  if (atEnd) {
    const doc = base !== undefined ? mergeDocs(base, node, env.ctx) : extentOf(node, env.ctx);
    if (doc !== undefined) yield* walkWithStep(doc, path, idx, env, valueStep);
    return;
  }
  if (unboundNext) {
    yield* walkUnboundNext(node, base, path, idx, env);
    return;
  }
  for (const [k, e] of evaluate(path[idx], env)) {
    yield* walkChild(node, base, path, idx, k, e);
  }
}

function stepGroundValue(val, path, from) {
  let cur = val;
  for (let i = from; i < path.length; i += 1) {
    if (cur === undefined) return undefined;
    cur = valueStep(cur, path[i]);
  }
  return cur;
}

/** Synchronous ground lookup into `data` (rules + base document). */
export function dataAtGround(path, env) {
  let node = env.ctx.program.tree;
  let base = env.ctx.data;
  for (let i = 0; i < path.length; i += 1) {
    const hasVirtual = node !== undefined && (node.rules !== null || node.children.size > 0);
    if (!hasVirtual) {
      for (let j = i; j < path.length; j += 1) {
        if (base === undefined) return undefined;
        base = baseStep(base, path[j]);
      }
      return base;
    }
    if (node.rules !== null) {
      const rs = node.rules;
      if (rs.kind === 'object') {
        const hit = evalObjectLookup(rs, path[i], env.ctx);
        if (hit !== undefined) return stepGroundValue(hit, path, i + 1);
      } else if (rs.kind === 'ref') {
        // L018-ref-heads: one ground key asks only for that key's subtree.
        const entry = refLookupEntry();
        if (entry === null) {
          const rv = evalRuleValue(rs, env.ctx);
          return stepGroundValue(rv, path, i);
        }
        const hit = entry.lookup(rs, path[i], env.ctx);
        if (hit !== undefined) return stepGroundValue(hit, path, i + 1);
      } else {
        const rv = evalRuleValue(rs, env.ctx);
        return stepGroundValue(rv, path, i);
      }
    }
    node = node.children.get(writtenKey(path[i]));
    base = base !== undefined ? baseStep(base, path[i]) : undefined;
  }
  if (node === undefined) return base;
  if (node.rules !== null) return evalRuleValue(node.rules, env.ctx);
  return base !== undefined ? mergeDocs(base, node, env.ctx) : extentOf(node, env.ctx);
}
