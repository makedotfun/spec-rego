// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs over
// the rule tree, dynamic dispatch (DESIGN.md "Leaves" and "Documents").
//
// The evaluation core walks a ref into `data` segment by segment. Where a segment is a variable not yet bound and
// the node it stands at holds no rules but packages below it, the core reads only the base document there, so
// `data.pkg[x]` over nested packages found nothing. OPA ranges over the node's extent instead: the object of every
// child's document, rules evaluated (an error in any of them is the ref's error). This leaf takes those refs over:
// it binds the variable to each child's key in order and hands the ref back to the core with that segment bound. A node that also holds base data is left to the core (base and virtual merged is L020's).

import { Env } from '../core/env.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { compare, isNumber, isObject, isString } from '../core/value.js';
import { writtenKey } from '../compiler/modules.js';
import { dataAt } from './eval.js';

/** The extent of a rule-tree node: the document at its path, an object of every child's value. */
const extent = (node, ctx) => dataAt(node.path, Env.of(ctx));
defineHook('extent', extent);

/** The base document one key further down, as far as it matters here (whether there is any). */
function baseBelow(base, key) {
  if (!isObject(base)) return base === undefined ? undefined : base;
  if (isString(key)) return base.get(key);
  return isNumber(key) ? base.get(key.text) : undefined;
}

/** Whether `base` holds anything a merge would add to the virtual document. */
const holdsBase = (base) => base !== undefined && !(isObject(base) && base.size === 0);

/** The ground value of segment `seg`, or undefined when it is not a scalar or a bound variable. */
function groundKey(seg, env) {
  if (seg.kind === 'Var') return env.lookup(seg.name);
  return seg.kind === 'Scalar' ? seg.value : undefined;
}

/** Where `ref` first ranges with an unbound variable over a node of packages: {idx, node} there, or null. */
function rangingPoint(ref, env) {
  let node = env.ctx.program.tree;
  let base = env.ctx.data;
  for (let idx = 0; idx < ref.path.length; idx += 1) {
    if (node === undefined || node.rules !== null || node.children.size === 0) return null;
    const seg = ref.path[idx];
    if (seg.kind === 'Var' && !env.isBound(seg.name)) return holdsBase(base) ? null : { idx, node };
    const key = groundKey(seg, env);
    if (key === undefined) return null;
    node = node.children.get(writtenKey(key));
    base = baseBelow(base, key);
  }
  return null;
}

/** The keys a node's extent may hold, in order: every child but a function's (a function is no document). */
function childKeys(node) {
  return [...node.children.values()]
    .filter((child) => child.rules?.kind !== 'function')
    .map((child) => child.key)
    .sort(compare);
}

/**
 * The [value, env] pairs of a ref into `data` that ranges over a node's extent; any other ref goes on. Each key is
 * bound in turn and the ref evaluated again, so only the documents the rest of the ref reaches are evaluated, as in
 * OPA: `data.pkg[x].q` reads `q` under each child, never the children's other rules.
 */
function* rangeOverExtent(ref, env, next) {
  const isData = ref.head.kind === 'Var' && ref.head.name === 'data' && !env.isBound('data');
  const point = isData ? rangingPoint(ref, env) : null;
  if (point === null) {
    yield* next();
    return;
  }
  const name = ref.path[point.idx].name;
  for (const key of childKeys(point.node)) yield* evaluate(ref, env.bind(name, key));
}

intercept('node', 'Ref', rangeOverExtent);
