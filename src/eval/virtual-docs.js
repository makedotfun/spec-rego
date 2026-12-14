// L019-virtual-docs. A package is a document when a ref stops there; when it
// continues through a variable, only the selected suffixes are demanded.
import { Env } from '../core/env.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook, hookOf, nodeOf, ruleOf } from '../core/registry.js';
import { childOf } from '../core/rule-tree.js';
import { compare, isNumber, isObject, keyOf, objectOf } from '../core/value.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';

// Resolve the tree by the key as written, but cache an evaluated rule by
// Rego value: two ground heads with numerically equal path segments can
// reach the same cache entry. Never share it between derived contexts.
const numericRules = new WeakMap();

function canonicalRule(rs, ctx) {
  if (!rs.path.some(isNumber)) return rs;
  let paths = numericRules.get(ctx);
  if (!paths) {
    paths = new Map();
    numericRules.set(ctx, paths);
  }
  const id = keyOf(rs.path);
  if (!paths.has(id)) paths.set(id, rs);
  return paths.get(id);
}

function document(node, ctx) {
  if (!node.rules) return extent(node, ctx);
  if (node.rules.kind === 'function') return undefined;
  const rs = canonicalRule(node.rules, ctx);
  if (rs.kind === 'object') return objectDocument(rs, ctx);
  if (!ctx.cache.has(rs)) {
    const entry = ruleOf(rs.kind);
    const value = typeof entry === 'function' ? entry(rs, ctx) : entry.value(rs, ctx);
    ctx.cache.set(rs, value);
  }
  return ctx.cache.get(rs);
}

// Different branches may resolve to equal keys (for example 1 and 1.0).
// Disjoint objects combine; a collision on a scalar leaves no document.
function combine(left, right) {
  if (!isObject(left) || !isObject(right)) return undefined;
  const entries = [...left];
  for (const [k, v] of right) {
    const value = left.has(k) ? combine(left.get(k), v) : v;
    if (value === undefined) return undefined;
    entries.push([k, value]);
  }
  return objectOf(entries);
}

function children(node) {
  return [...node.children.values()].sort((a, b) => compare(a.key, b.key));
}

function extent(node, ctx) {
  const entries = new Map();
  for (const child of children(node)) {
    // OPA hides the system package from the root document. Naming it
    // explicitly or binding a variable to its key still reaches it.
    if (node.path.length === 0 && child.key === 'system') continue;
    const value = document(child, ctx);
    if (value === undefined) continue;
    const id = keyOf(child.key);
    const prior = entries.get(id);
    if (prior === undefined) entries.set(id, [child.key, value]);
    else {
      const merged = combine(prior[1], value);
      if (merged === undefined) return undefined;
      entries.set(id, [prior[0], merged]);
    }
  }
  return objectOf(entries.values());
}

defineHook('extent', extent);

function* candidates(node, base, segment, env) {
  if (segment.kind !== 'Var' || env.isBound(segment.name)) {
    yield* evaluate(segment, env);
    return;
  }
  // Walking child keys rather than a fully materialized object preserves
  // written number spellings and avoids conflicts in unrelated branches.
  if (isObject(base)) {
    for (const key of base.keys()) {
      if (node.path.length === 0 && key === 'system') continue;
      if (!childOf(node, key)) yield [key, env.bind(segment.name, key)];
    }
  }
  for (const { key } of children(node)) yield [key, env.bind(segment.name, key)];
}

// Return control to the ordinary ref evaluator at a rule boundary. In
// particular, its partial-object evaluator can ask for a single key even
// when computing the whole object would conflict. The prefix has already
// been evaluated, so do not repeat its variable bindings or builtin calls.
// The ordinary Rego evaluator installs the L010 object cache, so nested partial
// objects include their complete children even when the first read is an extent.
function objectDocument(rs, ctx) {
  const ref = { kind: 'Ref', head: { kind: 'Var', name: 'data' }, path: scalarPath(rs.path) };
  return nodeOf('Ref')(ref, Env.of(ctx)).next().value?.[0];
}

const scalarPath = (path) => path.map((value) => ({ kind: 'Scalar', value, text: '' }));

function ordinary(ref, index, node, env) {
  const ground = scalarPath(node.path);
  const path = ground.concat(ref.path.slice(index));
  return nodeOf('Ref')({ ...ref, path }, env);
}

// L020 owns merging when both sources contribute to the same child. At
// the root, disjoint base keys can accompany a pure extent unchanged.
function* packageValue(ref, index, node, base, env) {
  const root = index === 0;
  const extra = isObject(base) && root ? [...base].filter(([k]) => k !== 'system') : [];
  const overlap = !root || extra.some(([k]) => childOf(node, k));
  if (base !== undefined && overlap) {
    yield* ordinary(ref, index, node, env);
    return;
  }
  const doc = hookOf('extent')(node, env.ctx);
  if (doc !== undefined) yield [extra.length ? objectOf([...extra, ...doc]) : doc, env];
}

function* walk(ref, index, node, base, env) {
  if (node === undefined) {
    yield* walkWithStep(base, ref.path, index, env, baseStep);
    return;
  }
  if (node.rules?.kind === 'function') return;
  if (node.rules) {
    if (node.rules.kind === 'object' && index < ref.path.length) yield* ordinary(ref, index, node, env);
    else yield* walkWithStep(document(node, env.ctx), ref.path, index, env, valueStep);
    return;
  }
  if (index === ref.path.length) {
    yield* packageValue(ref, index, node, base, env);
    return;
  }
  // A nonempty base at the same path may be a document replaced by
  // `with`; hand its enumeration back to the base/virtual walker.
  const segment = ref.path[index];
  if (index > 0 && base !== undefined && base?.size !== 0 && segment.kind === 'Var' && !env.isBound(segment.name)) {
    yield* ordinary(ref, index, node, env);
    return;
  }
  for (const [key, e] of candidates(node, base, segment, env)) {
    yield* walk(ref, index + 1, childOf(node, key), baseStep(base, key), e);
  }
}


/* Keep the seed's behavior for data replacement until L029 handles it.
 * Step the generator in scope, but restore the original context before
 * yielding a solution: following literals are outside this override. */
const legacyWithData = new WeakMap();
function* legacyOverride(literal, env, next) {
  const { program, data } = env.ctx;
  if (legacyWithData.has(program) || literal.with[0]?.target.head.name !== 'data') {
    yield* next();
    return;
  }
  const answers = next()[Symbol.iterator]();
  try {
    while (true) {
      let answer;
      legacyWithData.set(program, data);
      try {
        answer = answers.next();
      } finally {
        legacyWithData.delete(program);
      }
      if (answer.done) return;
      yield answer.value;
    }
  } finally {
    answers.return?.();
  }
}
intercept('literal', 'With', legacyOverride);

// L005 has its own reduced package walker. Intercept only data refs with a
// virtual tree, leaving literal, local, input and base-only queries alone.
intercept('node', 'Ref', (ref, env, next) => {
  if (ref.head.kind !== 'Var' || ref.head.name !== 'data' || env.isBound('data')) return next();
  const { tree } = env.ctx.program;
  if (!tree?.children.size) return next();
  if (legacyWithData.has(env.ctx.program) && legacyWithData.get(env.ctx.program) !== env.ctx.data) return next();
  return walk(ref, 0, tree, env.ctx.data, env);
});
