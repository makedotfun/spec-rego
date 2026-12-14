// Evaluating a rule tree node into its document (L018-ref-heads), demand-driven:
// a demand is the ground key path the reader needs below the node, and only
// contributions and children under that path are evaluated, so a conflict or a
// strict builtin error in a sibling branch is never seen by a direct lookup,
// as OPA's is not. No demand is the whole document. Rule contributions are
// inserted in definition order and the children's extent after them.

import { writtenKey } from '../../compiler/modules.js';
import { headValues } from '../../core/definitions.js';
import { Env } from '../../core/env.js';
import { CODES, RegoError, regoError } from '../../core/errors.js';
import { evalBody, evaluate } from '../../core/eval.js';
import { askRule, isDynamic, refText } from '../../core/rule-values.js';
import { equal, isObject, keyOf, objectOf } from '../../core/value.js';
import { baseStep } from '../../eval/eval/lookup.js';
import { nodeRuleLabel } from './conflicts.js';
import { docAtPath, isPrunable, mergeDoc, objectDoc, plainOf, setDoc, wholeDoc } from './doc.js';

const active = new WeakMap();

function labelOf(node) {
  const rule = node.rules?.rules[0] ?? node.rules?.default;
  return rule ? nodeRuleLabel(node, rule) : refText(node.path);
}

const isPrefixOf = (short, long) => short.length <= long.length
  && short.every((key, i) => equal(key, long[i]));

// A node re-entered for a demand at least as wide as one already under way is
// recursion; a narrower or sibling demand is a separate, filtered reading.
function enter(node, demand, ctx) {
  let stack = active.get(ctx);
  if (stack === undefined) {
    stack = [];
    active.set(ctx, stack);
  }
  const at = stack.findIndex((entry) => entry.node === node && isPrefixOf(demand, entry.demand));
  if (at !== -1) {
    const cycle = [...stack.slice(at).map((entry) => entry.label), labelOf(node)].join(' -> ');
    throw regoError(CODES.recursion, `rule ${labelOf(node)} is recursive: ${cycle}`);
  }
  const entry = { node, demand, label: labelOf(node) };
  stack.push(entry);
  return () => stack.splice(stack.indexOf(entry), 1);
}

const isBuiltinError = (err) => err instanceof RegoError
  && (err.code === CODES.evalType || err.code === CODES.evalBuiltin);

// A builtin's failure inside a rule makes that contribution undefined and is
// set aside, or stops the query under strict builtin errors.
function guarded(ctx, run) {
  try {
    run();
  } catch (err) {
    if (!isBuiltinError(err)) throw err;
    if (ctx.builtinErrors[ctx.builtinErrors.length - 1] !== err) ctx.builtinErrors.push(err);
    if (ctx.strict) throw err;
  }
}

function cachedValue(rs, ctx) {
  return ctx.cache.has(rs) ? ctx.cache.get(rs) : undefined;
}

// Under a partial parent only a definition's own head counts: a default's
// value and an else branch's are pruned, and definitions that disagree are
// the generic object conflict, as OPA's partial-object merging reports them.
function completeDoc(rs, ctx, underPartial) {
  if (underPartial) {
    let known;
    for (const rule of rs.rules) {
      guarded(ctx, () => {
        for (const value of headValues(rule, Env.of(ctx))) {
          if (known === undefined) known = value;
          else if (!equal(known, value)) {
            throw regoError(CODES.evalConflict, 'object keys must be unique');
          }
        }
      });
    }
    return known === undefined ? undefined : wholeDoc(known);
  }
  const value = cachedValue(rs, ctx);
  if (value !== undefined) return wholeDoc(value);
  if (rs.default === null) return undefined;
  const fallback = askRule('default', 'value', rs, ctx);
  return fallback === undefined ? undefined : wholeDoc(fallback, true);
}

function relSegments(rule) {
  let at = 0;
  while (at < rule.ref.path.length && rule.ref.path[at].kind === 'Scalar') at += 1;
  return rule.ref.path.slice(at);
}

const isContainsRule = (rule) => rule.kind === 'ref' && rule.key !== null;

function unboundVars(term, env, out) {
  if (term === null || typeof term !== 'object') return out;
  if (term.kind === 'Var') {
    if (!env.isBound(term.name)) out.push(term.name);
  } else if (term.items) term.items.forEach((item) => unboundVars(item, env, out));
  else if (term.entries) term.entries.flat().forEach((part) => unboundVars(part, env, out));
  return out;
}

const matchesDemand = (values, demand) => [...values].every(
  ([index, value]) => index >= demand.length || equal(value, demand[index]),
);

function insertLeaf(acc, segments, values, leaf) {
  const path = segments.map((_, index) => values.get(index));
  mergeDoc(acc, docAtPath(path, leaf));
}

function deferredSegments(segments, deferred, env, values, demand, insert) {
  if (deferred.length === 0) {
    if (matchesDemand(values, demand)) insert();
    return;
  }
  const [index, ...rest] = deferred;
  for (const [value, e] of evaluate(segments[index], env)) {
    values.set(index, value);
    deferredSegments(segments, rest, e, values, demand, insert);
    values.delete(index);
  }
}

function leafContributions(rule, segments, env, values, deferred, demand, acc) {
  const leafTerm = isContainsRule(rule) ? rule.key : rule.value;
  const leaves = leafTerm === null ? [[true, env]] : evaluate(leafTerm, env);
  for (const [value, e] of leaves) {
    const leaf = isContainsRule(rule) ? setDoc([value]) : wholeDoc(value);
    deferredSegments(segments, deferred, e, values, demand,
      () => insertLeaf(acc, segments, values, leaf));
  }
}

function segmentContributions(rule, segments, order, at, env, values, deferred, demand, acc) {
  if (at === order.length) {
    leafContributions(rule, segments, env, values, deferred, demand, acc);
    return;
  }
  const index = order[at];
  const term = segments[index];
  if (!isDynamic(term) && unboundVars(term, env, []).length > 0) {
    segmentContributions(rule, segments, order, at + 1, env, values, [...deferred, index], demand, acc);
    return;
  }
  for (const [value, e] of evaluate(term, env)) {
    values.set(index, value);
    if (matchesDemand(values, demand)) {
      segmentContributions(rule, segments, order, at + 1, e, values, deferred, demand, acc);
    }
    values.delete(index);
  }
}

function collectRule(rule, demand, ctx, acc) {
  const segments = relSegments(rule);
  const order = segments.map((_, index) => index)
    .sort((a, b) => Number(isDynamic(segments[b])) - Number(isDynamic(segments[a])));
  guarded(ctx, () => {
    for (const env of evalBody(rule.body, Env.of(ctx))) {
      segmentContributions(rule, segments, order, 0, env, new Map(), [], demand, acc);
    }
  });
}

// Adds a child's document to an extent, merging with a document already
// there under an equal key written differently (`p[1].r` beside `p[1.0].s`).
function putEntry(extent, key, doc) {
  const known = extent.entries.get(keyOf(key));
  if (known === undefined) extent.entries.set(keyOf(key), [key, doc]);
  else extent.entries.set(keyOf(key), [known[0], mergeDoc(known[1], doc)]);
}

// Children under equal keys written differently (`p[1]` beside `p[1.0]`) merge
// only when both are extents; when either holds rules the extent is absent,
// as OPA's rule tree reads the two spellings as one node it cannot extent.
function spellingCollision(node) {
  const seen = new Map();
  for (const child of node.children.values()) {
    const known = seen.get(keyOf(child.key));
    if (known !== undefined && known.written !== writtenKey(child.key)
      && (known.rules || child.rules !== null)) return true;
    seen.set(keyOf(child.key), { written: writtenKey(child.key), rules: child.rules !== null });
  }
  return false;
}

// The extent of a partial node's children, read under the partial parent:
// the same extent an unruled node gives, with no base document beneath it.
function childrenExtent(node, demand, ctx) {
  return node.children.size === 0 ? undefined : extentDoc(node, undefined, demand, ctx, true);
}

function partialDoc(node, demand, ctx) {
  const rs = node.rules;
  let acc = objectDoc();
  if (rs.kind === 'object' && demand.length > 0 && !rs.rules.some((rule) => rule.kind === 'ref')) {
    const value = askRule('object', 'lookup', rs, demand[0], ctx);
    if (value !== undefined) acc.entries.set(keyOf(demand[0]), [demand[0], wholeDoc(value)]);
  } else {
    for (const rule of rs.rules) collectRule(rule, demand, ctx, acc);
  }
  acc = mergeDoc(acc, childrenExtent(node, demand, ctx));
  if (demand.length > 0) return acc.entries.size === 0 ? undefined : acc;
  ctx.cache.set(rs, plainOf(acc));
  return acc;
}

function mergeBase(base, extent) {
  if (!isObject(base) || !isObject(extent)) return extent.size === 0 ? base : extent;
  const byKey = new Map(base.entries().map((pair) => [keyOf(pair[0]), pair]));
  for (const pair of extent.entries()) byKey.set(keyOf(pair[0]), pair);
  return objectOf(byKey.values());
}

function extentDoc(node, base, demand, ctx, underPartial) {
  if (demand !== null && demand.length > 0) {
    const child = node.children.get(writtenKey(demand[0]));
    const baseChild = base === undefined ? undefined : baseStep(base, demand[0]);
    if (child === undefined) {
      if (baseChild === undefined) return undefined;
      const doc = objectDoc();
      doc.entries.set(keyOf(demand[0]), [demand[0], wholeDoc(baseChild)]);
      return doc;
    }
    const doc = docAtNode(child, baseChild, demand.slice(1), ctx, underPartial);
    if (doc === undefined || (underPartial && isPrunable(doc))) return undefined;
    const extent = objectDoc();
    extent.entries.set(keyOf(child.key), [child.key, doc]);
    return extent;
  }
  if (spellingCollision(node)) return undefined;
  const extent = objectDoc();
  for (const child of node.children.values()) {
    const baseChild = base === undefined ? undefined : baseStep(base, child.key);
    const doc = docAtNode(child, baseChild, null, ctx, underPartial);
    if (doc !== undefined && !(underPartial && isPrunable(doc))) putEntry(extent, child.key, doc);
  }
  if (base === undefined) return extent;
  return wholeDoc(mergeBase(base, plainOf(extent)));
}

/**
 * The document of tree node `node` under `ctx`, filtered to the ground key
 * `demand` below it (null, or empty, for the whole document), or undefined
 * when the node contributes nothing there. `base` is the base document at the
 * node; `underPartial` says a partial rule above prunes empty documents and
 * defaults below it, as OPA's merging does.
 */
export function docAtNode(node, base, demand, ctx, underPartial) {
  const wanted = demand ?? [];
  const leave = enter(node, wanted, ctx);
  try {
    const rs = node.rules;
    if (rs === null) return extentDoc(node, base, demand, ctx, underPartial);
    if (rs.kind === 'function') return undefined;
    if (rs.kind === 'complete') return completeDoc(rs, ctx, underPartial);
    if (rs.kind === 'set') {
      const value = cachedValue(rs, ctx);
      return value === undefined ? undefined : setDoc(value.values());
    }
    return partialDoc(node, wanted, ctx);
  } finally {
    leave();
  }
}

