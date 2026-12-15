// L033-recursion: the `recursion` stage (DESIGN.md "Compile stages"): rules and functions that
// depend on themselves, as OPA v1.23.0's checkRuleRecursion reports them. The rule graph has an
// edge from a rule set to every rule set a data ref in one of its definitions may read: the set
// the ref names, every set under a ref that stops above rules (`data.t`, `data`), and the set a
// ref extends past (`data.t.p.q` reads `p`). A dynamic segment (`data.t[x]`, `data[input.path]`)
// makes the edge a may-be edge, explained by the values that would close the cycle, unless the
// body pins the segment away from those values (recursion/known.js). Every rule set on a cycle
// is reported, in the order a depth-first walk of the graph finishes them, with a cycle through
// it: `rule data.t.p is recursive: data.t.p -> data.t.q -> data.t.p`, or `may be recursive`
// with the closing ref's conditions when the cycle needs a dynamic segment to land.
//
// The core this leaf lands over checks short cycles itself inside its `modules` stage, before
// the stages OPA runs first (declarations, conflicts, functions, safety). That refusal is
// superseded here: the pipeline goes on, those stages report in OPA's order, and this stage
// then reports every cycle whole.

import { onStageError } from '../core/compile.js';
import { CODES, compileErrors } from '../core/errors.js';
import { defineStage } from '../core/registry.js';
import { refPathText, textOf } from '../core/text.js';
import { compareStrings, typeName } from '../core/value.js';
import { Narrowing, groundValue, segKey, termTypes } from './recursion/known.js';

const SKIP = new Set(['text', 'target', 'line', 'module', 'source']);

// Every AST node under `root`, a literal's `with` values included and its targets left out:
// a replaced document is not read by the rule that replaces it.
function walk(root, visit) {
  if (Array.isArray(root)) {
    for (const item of root) walk(item, visit);
    return;
  }
  if (root === null || typeof root !== 'object') return;
  if (typeof root.kind === 'string') visit(root);
  for (const [key, value] of Object.entries(root)) {
    if (SKIP.has(key)) continue;
    if (key === 'with') for (const modifier of value ?? []) walk(modifier.value, visit);
    else walk(value, visit);
  }
}

const fileOrder = (modules) => modules
  .map((mod, i) => [`module-${i}.rego`, mod])
  .sort((a, b) => compareStrings(a[0], b[0]))
  .map(([, mod]) => mod);

function nodeAt(tree, path) {
  let node = tree;
  for (const seg of path) node = node?.children.get(segKey(seg));
  return node;
}

// The rule sets of the program in first-definition order (modules in file-name order), each
// with the definitions that belong to it, else chains flattened to their links.
function ruleSets(program) {
  const sets = [];
  const byNode = new Map();
  for (const mod of fileOrder(program.modules)) {
    const pkg = mod.package.path.map((s) => s.value);
    for (const rule of mod.rules) {
      const head = [rule.ref.head.name];
      for (const seg of rule.ref.path) {
        if (seg.kind !== 'Scalar') break;
        head.push(seg.value);
      }
      const node = nodeAt(program.tree, [...pkg, ...head]);
      if (node?.rules === null || node === undefined) continue;
      let set = byNode.get(node);
      if (set === undefined) {
        set = { node, path: node.path, definitions: [], edges: [] };
        byNode.set(node, set);
        sets.push(set);
      }
      for (let link = rule; link !== null && link !== undefined; link = link.else) {
        set.definitions.push(link);
      }
    }
  }
  return sets;
}

const shownName = (v) => v.source ?? v.name;

// Whether dynamic segment `seg` may take the target segment value `want`, and the condition
// text for it when it may: null when the body pins it elsewhere, '' when it is ground and
// equal (no condition), else `x is "p"` with any collection the value came from.
function segmentCondition(seg, want, narrowing) {
  const ground = groundValue(seg);
  if (ground !== undefined) return segKey(ground) === segKey(want) ? '' : null;
  if (seg.kind === 'Var') {
    const known = narrowing.known.get(seg.name);
    if (known !== undefined && !known.values.some((v) => segKey(v) === segKey(want))) return null;
    const types = narrowing.types.get(seg.name);
    if (types !== undefined && !types.has(typeName(want))) return null;
    const listed = known?.listed ? ` (${shownName(seg)} is one of ${known.listed})` : '';
    return `${shownName(seg)} is ${textOf(want)}${listed}`;
  }
  const types = termTypes(seg);
  if (types !== null && !types.has(typeName(want))) return null;
  return `${seg.text} is ${textOf(want)}`;
}

// The edge a data ref makes to `set`, or null: definite when every segment is ground and
// matches, a may-be edge with its conditions when a dynamic segment must land just so. A ref
// shorter than the set's path reads the whole extent under it; a longer one reads through it.
function refEdge(ref, set, narrowing) {
  const conditions = [];
  const shared = Math.min(ref.path.length, set.path.length);
  for (let i = 0; i < shared; i += 1) {
    const condition = segmentCondition(ref.path[i], set.path[i], narrowing);
    if (condition === null) return null;
    if (condition !== '') conditions.push(condition);
  }
  return { to: set, may: conditions.length > 0, ref: ref.text, conditions };
}

function addEdge(from, edge) {
  if (edge === null) return;
  const prev = from.edges.find((e) => e.to === edge.to);
  if (prev === undefined) from.edges.push(edge);
  else if (prev.may && !edge.may) Object.assign(prev, edge);
}

function collectEdges(set, sets, byPath) {
  for (const definition of set.definitions) {
    const narrowing = new Narrowing();
    const parts = [definition.ref.path, definition.args, definition.key, definition.value, definition.body];
    walk(parts, (node) => narrowing.visit(node));
    narrowing.finish();
    walk(parts, (node) => {
      if (node.kind === 'Call' && node.target?.kind === 'function') {
        const target = byPath.get(node.target.path.map(segKey).join('\n'));
        if (target !== undefined) addEdge(set, { to: target, may: false, ref: node.fn.text, conditions: [] });
      } else if (node.kind === 'Ref' && node.head.kind === 'Var' && node.head.name === 'data') {
        for (const target of sets) addEdge(set, refEdge(node, target, narrowing));
      }
    });
  }
}

// The rule sets on a cycle (a strongly connected component with a way back to itself, or a
// self edge), by Kosaraju's algorithm over the edge order.
function cyclicSets(sets) {
  const finished = [];
  const seen = new Set();
  const visit = (set) => {
    seen.add(set);
    for (const edge of set.edges) if (!seen.has(edge.to)) visit(edge.to);
    finished.push(set);
  };
  for (const set of sets) if (!seen.has(set)) visit(set);
  const reverse = new Map(sets.map((s) => [s, []]));
  for (const set of sets) for (const edge of set.edges) reverse.get(edge.to).push(set);
  const assigned = new Set();
  const cyclic = new Set();
  for (const set of [...finished].reverse()) {
    if (assigned.has(set)) continue;
    const component = [];
    const stack = [set];
    assigned.add(set);
    while (stack.length > 0) {
      const cur = stack.pop();
      component.push(cur);
      for (const prev of reverse.get(cur)) {
        if (!assigned.has(prev)) {
          assigned.add(prev);
          stack.push(prev);
        }
      }
    }
    if (component.length > 1 || component[0].edges.some((e) => e.to === component[0])) {
      for (const member of component) cyclic.add(member);
    }
  }
  return { cyclic, finished };
}

// A shortest cycle through `start`, definite edges only when `definite` holds: the edges of
// the cycle in order, or null.
function cycleThrough(start, definite) {
  const queue = [[start, []]];
  const seen = new Set([start]);
  while (queue.length > 0) {
    const [cur, path] = queue.shift();
    for (const edge of cur.edges) {
      if (definite && edge.may) continue;
      if (edge.to === start) return [...path, edge];
      if (!seen.has(edge.to)) {
        seen.add(edge.to);
        queue.push([edge.to, [...path, edge]]);
      }
    }
  }
  return null;
}

function cycleError(set) {
  const cycle = cycleThrough(set, true) ?? cycleThrough(set, false);
  const nodes = [set, ...cycle.map((e) => e.to)];
  const chain = nodes.map((s) => refPathText(s.path)).join(' -> ');
  const mayEdge = cycle.find((e) => e.may);
  if (mayEdge === undefined) {
    return { code: CODES.recursion, message: `rule ${refPathText(set.path)} is recursive: ${chain}` };
  }
  const target = refPathText(mayEdge.to.path);
  const explain = mayEdge.conditions.length > 0
    ? ` (${mayEdge.ref} refers to ${target} if ${mayEdge.conditions.join(' and ')})`
    : '';
  return { code: CODES.recursion, message: `rule ${refPathText(set.path)} may be recursive: ${chain}${explain}` };
}

/** The `recursion` stage: every rule set of `program` that depends on itself, reported. */
export function checkRecursion(program) {
  if (program.tree === null || program.tree === undefined) return;
  const sets = ruleSets(program);
  const byPath = new Map(sets.map((s) => [s.path.map(segKey).join('\n'), s]));
  for (const set of sets) collectEdges(set, sets, byPath);
  const { cyclic, finished } = cyclicSets(sets);
  const errors = finished.filter((s) => cyclic.has(s)).map(cycleError);
  if (errors.length > 0) throw compileErrors(errors);
}

defineStage('recursion', checkRecursion);

// The modules stage's own short-cycle refusal stands aside for this stage (see the header):
// the stages between them report first, as OPA orders them, and this stage reports whole.
onStageError((stage, error, program) => stage === 'modules'
  && error?.code === CODES.recursion && program.tree !== null && program.tree !== undefined);
