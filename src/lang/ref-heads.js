// L018-ref-heads: General ref heads: `p.q[x].r := v`, `a.b contains x`, variables anywhere in a head
// (DESIGN.md "Rules and documents"), plus keyword refs (`as.foo`, `default.foo`, `if.foo`).

import { treeNodeAt, writtenKey } from '../compiler/modules.js';
import { afterStages } from '../core/compile.js';
import { CODES, regoError } from '../core/errors.js';
import { evaluate } from '../core/eval.js';
import { defineRule, hookOf, ruleOf } from '../core/registry.js';
import { spelling } from '../core/respell.js';
import { refPathText } from '../core/text.js';
import { equal, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkData, walkWithStep } from '../eval/eval/lookup.js';
import { ruleSetValue } from '../eval/eval/rules.js';
import { wrapSyntax } from './ref-heads/keywords.js';
import { evalRefWhole, firstDynamicIndex, isContainsRule, lookupRefPath } from './ref-heads/trie.js';

const CONFLICT_MSG = 'object keys must be unique';
const COMPOSITES = new Set(['ArrayTerm', 'ObjectTerm', 'SetTerm']);
const refSubtreeCache = new WeakMap();
const objValueCache = new WeakMap();

function groundPrefix(ref) {
  return ref.path.slice(0, firstDynamicIndex(ref.path)).map((s) => s.value);
}

function prepareRefHeads(program) {
  const groups = new Map();
  for (const mod of program.modules) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      if (rule.kind === 'function') continue;
      const fullPath = [...pkg, rule.ref.head.name, ...groundPrefix(rule.ref)];
      const k = fullPath.map(writtenKey).join('/');
      let entry = groups.get(k);
      if (entry === undefined) {
        entry = { rules: [], kinds: new Set(), hasContains: false };
        groups.set(k, entry);
      }
      entry.rules.push(rule);
      entry.kinds.add(rule.kind);
      if (isContainsRule(rule)) entry.hasContains = true;
    }
  }
  for (const { rules, kinds, hasContains } of groups.values()) {
    if (kinds.has('ref') && kinds.has('object') && kinds.size === 2 && !hasContains) {
      for (const rule of rules) {
        if (rule.kind === 'object') {
          rule.kind = 'ref';
          rule.key = null;
        }
      }
    }
  }
}

function spellRefHeads(program) {
  for (const mod of program.modules) {
    for (const rule of mod.rules) {
      if (rule.kind !== 'ref') continue;
      const extra = [];
      for (const seg of rule.ref.path) {
        if (seg.kind !== 'Scalar' && seg.kind !== 'Var') {
          extra.push({ kind: 'Expr', term: { kind: 'ArrayTerm', items: [seg], text: seg.text }, negated: false, with: [], text: seg.text });
        }
      }
      if (extra.length > 0) rule.body = [...rule.body, ...extra];
    }
  }
}

spelling(spellRefHeads);

function hasRefRule(node) {
  if (node === undefined) return false;
  const cached = refSubtreeCache.get(node);
  if (cached !== undefined) return cached;
  let found = node.rules !== null && node.rules.kind === 'ref';
  if (!found) {
    for (const child of node.children.values()) {
      if (hasRefRule(child)) {
        found = true;
        break;
      }
    }
  }
  refSubtreeCache.set(node, found);
  return found;
}

function isOpenSeg(seg, env) {
  return (seg.kind === 'Var' && !env.isBound(seg.name)) || COMPOSITES.has(seg.kind);
}

function cachedObjectDoc(rs, ctx) {
  let map = objValueCache.get(ctx);
  if (map === undefined) {
    map = new Map();
    objValueCache.set(ctx, map);
  }
  if (map.has(rs)) return map.get(rs);
  const impl = ruleOf('object');
  const val = typeof impl?.value === 'function' ? impl.value(rs, ctx) : ruleSetValue(rs, ctx);
  map.set(rs, val);
  return val;
}

function nodeDocWithRef(node, ctx) {
  if (node.rules === null) return extentWithRef(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  if (node.rules.kind === 'object') return cachedObjectDoc(node.rules, ctx);
  return ruleSetValue(node.rules, ctx);
}

function extentWithRef(node, ctx) {
  const hook = hookOf('extent');
  if (typeof hook === 'function') return hook(node, ctx);
  const pairs = [];
  for (const child of node.children.values()) {
    const v = nodeDocWithRef(child, ctx);
    if (v !== undefined) pairs.push([child.key, v]);
  }
  return objectOf(pairs);
}

function mergePlain(base, ext) {
  if (isObject(base) && isObject(ext)) {
    const byKey = new Map();
    for (const [k, v] of base.entries()) byKey.set(keyOf(k), [k, v]);
    for (const [k, v] of ext.entries()) byKey.set(keyOf(k), [k, v]);
    return objectOf([...byKey.values()]);
  }
  return isObject(ext) && ext.size === 0 ? base : ext;
}

function mergeDocsWithRef(base, node, ctx) {
  const hook = hookOf('merge');
  if (typeof hook === 'function') return hook(base, node, ctx);
  return mergePlain(base, extentWithRef(node, ctx));
}

function* evalBoundPrefix(path, idx, env, acc = []) {
  if (idx === path.length || isOpenSeg(path[idx], env)) {
    yield [acc, idx, env];
    return;
  }
  for (const [k, e] of evaluate(path[idx], env)) {
    yield* evalBoundPrefix(path, idx + 1, e, [...acc, k]);
  }
}

function* walkValueTail(val, path, idx, env) {
  if (val === undefined) return;
  if (idx === path.length) {
    yield [val, env];
    return;
  }
  const seg = path[idx];
  if (COMPOSITES.has(seg.kind)) {
    for (const [k, e] of evaluate(seg, env)) {
      const nextVal = valueStep(val, k);
      if (nextVal !== undefined) yield* walkValueTail(nextVal, path, idx + 1, e);
    }
    return;
  }
  yield* walkWithStep(val, path, idx, env, valueStep);
}

function* walkObjectNode(node, base, path, idx, env) {
  const seg = path[idx];
  const open = idx < path.length && isOpenSeg(seg, env);
  if (idx === path.length || open) {
    const val = cachedObjectDoc(node.rules, env.ctx);
    if (val !== undefined) yield* walkValueTail(val, path, idx, env);
    return;
  }
  const objImpl = ruleOf('object');
  if (typeof objImpl?.lookup !== 'function') {
    yield* walkData(path, idx, node, base, env);
    return;
  }
  for (const [k, e] of evaluate(seg, env)) {
    const hit = objImpl.lookup(node.rules, k, e.ctx);
    const child = node.children.get(writtenKey(k));
    if (hit !== undefined) {
      const cv = child !== undefined ? nodeDocWithRef(child, e.ctx) : undefined;
      if (cv !== undefined && !equal(hit, cv)) throw regoError(CODES.evalConflict, CONFLICT_MSG);
      yield* walkValueTail(hit, path, idx + 1, e);
    } else {
      const baseChild = base !== undefined ? baseStep(base, k) : undefined;
      yield* walkDataRef(path, idx + 1, child, baseChild, e);
    }
  }
}

function* walkUnboundPkg(node, base, path, idx, env) {
  const kids = [...node.children.values()];
  if (base !== undefined || kids.some((c) => c.rules === null && c.children.size > 0)) {
    if (base !== undefined) yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  yield* walkValueTail(extentWithRef(node, env.ctx), path, idx, env);
}

function* walkRefRuleNode(node, path, idx, env) {
  if (idx === path.length || isOpenSeg(path[idx], env)) {
    const whole = ruleSetValue(node.rules, env.ctx);
    if (whole !== undefined) yield* walkValueTail(whole, path, idx, env);
    return;
  }
  for (const [queryKeys, nextIdx, e] of evalBoundPrefix(path, idx, env)) {
    const hit = lookupRefPath(node, queryKeys, e.ctx);
    if (hit !== undefined) yield* walkValueTail(hit, path, nextIdx, e);
  }
}

function* stepContainer(path, idx, node, base, env) {
  const seg = path[idx];
  if (seg.kind === 'Var' && !env.isBound(seg.name)) {
    yield* walkUnboundPkg(node, base, path, idx, env);
    return;
  }
  for (const [k, nextEnv] of evaluate(seg, env)) {
    const nextNode = node.children.get(writtenKey(k));
    const nextBase = base === undefined ? undefined : baseStep(base, k);
    yield* walkDataRef(path, idx + 1, nextNode, nextBase, nextEnv);
  }
}

function* walkDataRef(path, idx, node, base, env) {
  if (node === undefined) {
    yield* walkWithStep(base, path, idx, env, baseStep);
    return;
  }
  if (idx === path.length && node.rules === null) {
    yield [base !== undefined ? mergeDocsWithRef(base, node, env.ctx) : extentWithRef(node, env.ctx), env];
    return;
  }
  if (node.rules === null) {
    yield* stepContainer(path, idx, node, base, env);
    return;
  }
  if (node.rules.kind === 'ref') yield* walkRefRuleNode(node, path, idx, env);
  else if (node.rules.kind === 'object') yield* walkObjectNode(node, base, path, idx, env);
  else yield* walkData(path, idx, node, base, env);
}

function wrapRef(origEvalRef) {
  return function* evalRefWithRefHeads(node, env) {
    if (node.head.kind === 'Var' && node.head.name === 'data' && !env.isBound('data') && hasRefRule(env.ctx.program.tree)) {
      yield* walkDataRef(node.path, 0, env.ctx.program.tree, env.ctx.data, env);
      return;
    }
    yield* origEvalRef(node, env);
  };
}

function pathsStaticallyOverlap(a, b) {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i += 1) {
    if (a[i].kind === 'Scalar' && b[i].kind === 'Scalar' && !equal(a[i].value, b[i].value)) return false;
  }
  return true;
}

function checkRuleSetRefConflicts(rs) {
  const containsRules = rs.rules.filter((r) => isContainsRule(r));
  const valueRules = rs.rules.filter((r) => !isContainsRule(r));
  if (containsRules.length === 0 || valueRules.length === 0) return;
  if (containsRules.some((c) => valueRules.some((v) => pathsStaticallyOverlap(c.ref.path, v.ref.path)))) {
    throw regoError(CODES.type, `conflicting rules ${refPathText(rs.path)} found`);
  }
}

function checkNodeRefConflicts(node) {
  if (node === null || node === undefined) return;
  if (node.rules?.kind === 'ref') checkRuleSetRefConflicts(node.rules);
  for (const child of node.children.values()) checkNodeRefConflicts(child);
}

afterStages((program) => checkNodeRefConflicts(program.tree));

function evalRefRuleSet(rs, ctx) {
  const node = treeNodeAt(ctx.program.tree, rs.path);
  return node === undefined ? undefined : evalRefWhole(node, ctx);
}

defineRule('ref', { value: evalRefRuleSet, prepare: prepareRefHeads, wrapSyntax, wrapRef });

