// L019-virtual-docs: Virtual documents: a ref that stops above rules (a package as an object), variables in refs
// over the rule tree, dynamic dispatch (DESIGN.md "Rules and documents").
//
// A node of the rule tree that holds no rules of its own still names a document: its extent, an object of every
// child's document, undefined rules and functions left out and an empty package kept as {}. The evaluation core
// already reads that object where a ref stops at such a node, and where a variable runs over a flat package of
// rules; this leaf registers the extent as the design's hook and takes the walk of a `data` ref over for the
// places the core reads the base document alone: a variable over nested packages, over ground multi-key heads,
// over the root, or over a node the base document also reaches. There the document is the node's extent (merged
// over the base document at that path, as the core merges it where a ref stops) and the rest of the ref walks on
// in it, so a variable binds to each key in turn, a later variable or ground key reads inside the child it
// chose, and a conflict anywhere in the extent is raised, as OPA raises it for a ref that reads the whole
// document. A key that is only known at run time -- a bound variable, an input field, another rule's value --
// is followed through the tree as written, so dynamic dispatch lands on the same child a ground ref names, and
// a function named that way is undefined, never a value. Everything else is handed back untouched: a rule
// set's own value and lookups, the base document where no rules stand, and a ref that stops at a node.

import { writtenKey } from '../compiler/modules.js';
import { evaluate, intercept } from '../core/eval.js';
import { defineHook } from '../core/registry.js';
import { baseStep, valueStep, walkWithStep } from './eval/lookup.js';
import { extentOf } from './eval/rules.js';

defineHook('extent', extentOf);

// Refs this leaf built to hand a settled prefix back to the evaluators behind it; they are not walked again.
const settled = new WeakSet();

// The key a segment names without running anything: a scalar's value, or a bound variable's. A pair, so that a
// key of null is told from a segment that names nothing yet.
function knownKey(segment, env) {
  if (segment.kind === 'Scalar') return [segment.value];
  if (segment.kind === 'Var' && env.isBound(segment.name)) return [env.lookup(segment.name)];
  return null;
}

// The ref `ref` with its first `keys.length` segments replaced by those keys, for the evaluators behind this leaf,
// stopping there when `whole` is false.
function handedBack(ref, keys, whole = true) {
  const path = keys.map((value, i) => ({ kind: 'Scalar', value, text: ref.path[i].text }));
  const built = { ...ref, path: whole ? [...path, ...ref.path.slice(keys.length)] : path };
  settled.add(built);
  return built;
}

// The document at `keys`, read as a ref that stops there is read: through every evaluator behind this leaf, so a
// rule leaf's own value, its cache and its conflicts are the ones a ground ref would meet.
function documentAt(ref, keys, env) {
  for (const [doc] of evaluate(handedBack(ref, keys, false), env)) return doc;
  return undefined;
}

/**
 * The [value, env] pairs of `ref` from its segment `at` on, standing at the rule-tree `node` (or undefined)
 * over the base document `base`, the segments before `at` having named `keys`. `touched` says a segment was
 * run on the way here, so the ref as written cannot simply be handed back whole; until then `next` answers
 * exactly as it would have, which keeps a plain ref into a rule the core's own read.
 */
function* walk(ref, at, node, base, keys, env, touched, next) {
  if (node?.rules?.kind === 'function') return;
  const aboveRules = node !== undefined && node.rules === null && node.children.size > 0;
  if (!aboveRules || at === ref.path.length) {
    yield* touched ? evaluate(handedBack(ref, keys), env) : next();
    return;
  }
  const segment = ref.path[at];
  if (segment.kind === 'Var' && !env.isBound(segment.name)) {
    const doc = documentAt(ref, keys, env);
    yield* walkWithStep(doc, ref.path, at, env, valueStep);
    return;
  }
  const known = knownKey(segment, env);
  const runs = known === null ? evaluate(segment, env) : [[known[0], env]];
  for (const [key, bound] of runs) {
    const child = node.children.get(writtenKey(key));
    const under = base !== undefined ? baseStep(base, key) : undefined;
    yield* walk(ref, at + 1, child, under, [...keys, key], bound, touched || known === null, next);
  }
}

intercept('node', 'Ref', (ref, env, next) => {
  const data = ref.head.kind === 'Var' && ref.head.name === 'data' && !env.isBound('data');
  if (!data || settled.has(ref)) return next();
  return walk(ref, 0, env.ctx.program.tree, env.ctx.data, [], env, false, next);
});
