// L033-recursion: the `recursion` stage (DESIGN.md "Compile stages"): rules and functions that depend on
// themselves, rego_recursion_error. A rule depends on every rule set a `data` ref in its head key or value, its
// body (comprehensions, `every`, negated and `with` values included; a `with` target is replaced, not read) or
// its `else` chain may read: a ref that stops above a rule set reads the whole extent under it, a ref that goes
// past a rule set reads into its value, and a ref with a non-ground segment may read any rule set whose path the
// ground segments do not rule out. A cycle in that graph is OPA's error, named from the first rule of the cycle
// in module (file-name) and source order: `rule data.test.p is recursive: data.test.p -> data.test.q ->
// data.test.p`, or `may be recursive` when a link of the cycle is only a possible reading, explained as OPA
// explains it (`(data.test[x] refers to data.test.p if x is "p")`).

import { onStageError } from '../core/compile.js';
import { CODES, regoError } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText, textOf } from '../core/text.js';
import { isNumber, keyOf } from '../core/value.js';

// The tree's child key for a path segment value: a number by its text, anything else by its canonical key.
const segKey = (v) => (isNumber(v) ? `n:${v.text}` : keyOf(v));

// The rule tree node at `path` (segment values), or undefined.
function nodeAt(tree, path) {
  let node = tree;
  for (const seg of path) {
    if (node === undefined) return undefined;
    node = node.children.get(segKey(seg));
  }
  return node;
}

// A rule head ref's ground prefix: the segments that place its rule set in the tree.
function groundPrefix(ref) {
  const out = [];
  for (const seg of ref.path) {
    if (seg.kind !== 'Scalar') break;
    out.push(seg.value);
  }
  return out;
}

// Modules in file-name order, as OPA sorts them (module-10.rego before module-2.rego).
function orderedModules(modules) {
  return modules
    .map((m, i) => [`module-${i}.rego`, m])
    .sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map(([, m]) => m);
}

// The rule sets of the program, in the order their first rule is defined: {node, path, edges}.
function ruleSets(program) {
  const sets = [];
  const seen = new Set();
  for (const mod of orderedModules(program.modules)) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      const node = nodeAt(program.tree, [...pkg, rule.ref.head.name, ...groundPrefix(rule.ref)]);
      if (node?.rules && !seen.has(node)) {
        seen.add(node);
        sets.push({ node, path: node.path, edges: [] });
      }
    }
  }
  return sets;
}

const SKIP = new Set(['kind', 'text', 'target', 'module', 'name', 'infix', 'default', 'assign', 'negated', 'multiline', 'source', 'line']);

// Every `data` ref a rule reads: its head path segments, key, value, body and `else` chain, at any depth
// (a comprehension's body, an `every` body, a template part, a ref segment that is itself a ref). A `with`
// modifier's value is read; its target is not.
function dataRefs(rule, out = []) {
  const visit = (x) => {
    if (Array.isArray(x)) {
      x.forEach(visit);
      return;
    }
    if (x === null || typeof x !== 'object') return;
    if (x.kind === 'Ref' && x.head?.kind === 'Var' && x.head.name === 'data') out.push(x);
    for (const [field, value] of Object.entries(x)) {
      if (SKIP.has(field)) continue;
      if (field === 'with') (value ?? []).forEach((m) => visit(m.value));
      else visit(value);
    }
  };
  visit([rule.ref.path, rule.key, rule.value, rule.body]);
  if (rule.else) dataRefs(rule.else, out);
  return out;
}

// Whether `ref` may read the rule set at `path`, and if the reading is only possible, how OPA explains it.
// The ground segments must agree as far as both go; a non-ground segment may take the set's segment there.
function reading(ref, path) {
  const bindings = [];
  let may = false;
  const n = Math.min(ref.path.length, path.length);
  for (let i = 0; i < n; i++) {
    const seg = ref.path[i];
    if (seg.kind === 'Scalar') {
      if (segKey(seg.value) !== segKey(path[i])) return null;
    } else {
      may = true;
      if (seg.kind === 'Var') bindings.push(`${seg.name} is ${textOf(path[i])}`);
    }
  }
  const explain = may && bindings.length > 0
    ? ` (${ref.text} refers to ${refPathText(path)} if ${bindings.join(' and ')})`
    : '';
  return { may, explain };
}

// The dependency edges of one rule: to every rule set one of its refs may read, in first-read order. A set
// read for certain by one ref and only possibly by another is a certain edge.
function addEdges(rule, sets, edges) {
  for (const ref of dataRefs(rule)) {
    for (const set of sets) {
      const read = reading(ref, set.path);
      if (read === null) continue;
      const edge = edges.find((e) => e.to === set);
      if (edge === undefined) edges.push({ to: set, ...read });
      else if (edge.may && !read.may) {
        edge.may = false;
        edge.explain = '';
      }
    }
  }
}

// A cycle from `start` back to itself, {cycle, edges}, or null. Depth-first in edge order; a set fully
// explored without reaching `start` is not explored again.
function findCycle(start) {
  const path = [start];
  const via = [];
  const onPath = new Set([start]);
  const safe = new Set();
  const frames = [{ set: start, idx: 0 }];
  while (frames.length > 0) {
    const frame = frames[frames.length - 1];
    if (frame.idx >= frame.set.edges.length) {
      frames.pop();
      safe.add(frame.set);
      if (frame.set !== start) {
        path.pop();
        via.pop();
        onPath.delete(frame.set);
      }
      continue;
    }
    const edge = frame.set.edges[frame.idx];
    frame.idx += 1;
    if (edge.to === start) return { cycle: [...path, start], edges: [...via, edge] };
    if (onPath.has(edge.to) || safe.has(edge.to)) continue;
    path.push(edge.to);
    via.push(edge);
    onPath.add(edge.to);
    frames.push({ set: edge.to, idx: 0 });
  }
  return null;
}

/** The `recursion` stage over `program`: throws rego_recursion_error for the first cycle of the rule graph. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const sets = ruleSets(program);
  const byNode = new Map(sets.map((s) => [s.node, s]));
  for (const mod of orderedModules(program.modules)) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      const node = nodeAt(program.tree, [...pkg, rule.ref.head.name, ...groundPrefix(rule.ref)]);
      const set = node === undefined ? undefined : byNode.get(node);
      if (set !== undefined) addEdges(rule, sets, set.edges);
    }
  }
  for (const set of sets) {
    const found = findCycle(set);
    if (found === null) continue;
    const mayEdge = found.edges.find((e) => e.may);
    const kind = mayEdge === undefined ? 'is recursive' : 'may be recursive';
    const chain = found.cycle.map((s) => refPathText(s.path)).join(' -> ');
    throw regoError(CODES.recursion, `rule ${refPathText(set.path)} ${kind}: ${chain}${mayEdge?.explain ?? ''}`);
  }
}

defineStage('recursion', checkRecursion);

// OPA checks recursion before types, but the core's `modules` stage reports some type errors itself, before
// this stage runs. A type error there that is neither a rule conflict (the `conflicts` stage, before this
// one) nor an undefined function (the `functions` stage, also before) is the type checker's, so this stage's
// error, if it has one, goes first.
onStageError((stage, error, program) => {
  if (stage !== 'modules' || error?.code !== CODES.type || program.tree === null) return false;
  if (/^(conflicting rules|multiple default rules|undefined function) /.test(error.message)) return false;
  checkRecursion(program);
  return false;
});
